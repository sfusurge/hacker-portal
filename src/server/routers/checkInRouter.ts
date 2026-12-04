import { databaseClient } from '@/db/client';
import {
    checkIns,
    getEventCheckInCountSchema,
    getUniqueHackersInRangeSchema,
    getWaiverStateSchema,
    insertCheckInSchema,
    isCheckInSchema,
} from '@/db/schema/checkIn';
import { user as usersTable } from '@/db/schema/users/users';
import { ResourceNotFoundError } from '../exceptions';
import { TRPCError } from '@trpc/server';
import { adminProcedure, router } from '../trpc';
import {
    and,
    asc,
    count,
    countDistinct,
    eq,
    gte,
    lte,
    notInArray,
} from 'drizzle-orm';
import { events } from '@/db/schema/events';
import { applications } from '@/db/schema/applications';
import { isEligibleForHackathonTicketQr } from '@/lib/applicationAcceptStatus';
import { ADMIN_ROLES_EXCLUDED_FROM_STATS } from '@/lib/auth/roles';
import { assignHouseIfNeeded } from '@/server/houses/assignHouse';
import { syncChallengesForEventCheckIn } from '@/server/challenges/linkedEvents';
import { getEffectiveWaiverStatus } from '@/lib/applications/under19';

export const checkInRouter = router({
    checkIn: adminProcedure
        .input(insertCheckInSchema)
        .mutation(async ({ input }) => {
            const [eventRow] = await databaseClient
                .select({
                    hackathonId: events.hackathonId,
                })
                .from(events)
                .where(eq(events.id, input.eventId))
                .limit(1);

            if (!eventRow) {
                throw new TRPCError({
                    code: 'NOT_FOUND',
                    message: `Cannot find event with id ${input.eventId}`,
                });
            }

            const [[targetUser], [application]] = await Promise.all([
                databaseClient
                    .select({ id: usersTable.id })
                    .from(usersTable)
                    .where(eq(usersTable.id, input.userId))
                    .limit(1),
                databaseClient
                    .select({
                        currentStatus: applications.currentStatus,
                        hsFlagged: applications.hsFlagged,
                        waiverStatus: applications.waiverStatus,
                    })
                    .from(applications)
                    .where(
                        and(
                            eq(applications.hackathonId, eventRow.hackathonId),
                            eq(applications.userId, input.userId)
                        )
                    )
                    .limit(1),
            ]);

            if (!targetUser) {
                throw new ResourceNotFoundError({
                    id: input.userId,
                    resourceType: 'user',
                });
            }

            if (!isEligibleForHackathonTicketQr(application?.currentStatus)) {
                throw new TRPCError({
                    code: 'FORBIDDEN',
                    message: 'USER NOT ACCEPTED',
                });
            }

            // Under-19 hackers need an in-person, signed SFSS waiver on file
            // before check-in can complete.
            const under19 = application?.hsFlagged === true;
            const waiverVerified = application?.waiverStatus === 'verified';
            if (
                under19 &&
                !waiverVerified &&
                input.waiverAcknowledged !== true
            ) {
                throw new TRPCError({
                    code: 'PRECONDITION_FAILED',
                    message: 'WAIVER_REQUIRED',
                });
            }

            const markWaiverVerified =
                under19 && !waiverVerified && input.waiverAcknowledged === true;

            // Event check-ins never award points — only challenges do.
            await databaseClient.transaction(async (tx) => {
                if (markWaiverVerified) {
                    await tx
                        .update(applications)
                        .set({ waiverStatus: 'verified' })
                        .where(
                            and(
                                eq(
                                    applications.hackathonId,
                                    eventRow.hackathonId
                                ),
                                eq(applications.userId, input.userId)
                            )
                        );
                }

                await tx
                    .insert(checkIns)
                    .values({
                        eventId: input.eventId,
                        userId: input.userId,
                        pointsAwarded: 0,
                    })
                    .onConflictDoNothing({
                        target: [checkIns.userId, checkIns.eventId],
                    });
            });

            await syncChallengesForEventCheckIn(input.eventId, input.userId);

            // Fallback assign house if assignment was skipped in RSVP
            try {
                await assignHouseIfNeeded(eventRow.hackathonId, input.userId);
            } catch (error) {
                console.error(
                    'House assignment fallback failed during checkin:',
                    error
                );
            }

            return true;
        }),

    getWaiverState: adminProcedure
        .input(getWaiverStateSchema)
        .query(async ({ input }) => {
            const [application] = await databaseClient
                .select({
                    hsFlagged: applications.hsFlagged,
                    waiverStatus: applications.waiverStatus,
                })
                .from(applications)
                .where(
                    and(
                        eq(applications.hackathonId, input.hackathonId),
                        eq(applications.userId, input.userId)
                    )
                )
                .limit(1);

            const under19 = application?.hsFlagged === true;
            const waiverStatus = application?.waiverStatus ?? 'not_required';

            return {
                under19,
                waiverStatus: getEffectiveWaiverStatus(under19, waiverStatus),
            };
        }),

    isCheckedIn: adminProcedure
        .input(isCheckInSchema)
        .query(async ({ input }) => {
            const checkInRecord = await databaseClient
                .select({ checkInTime: checkIns.checkInTime })
                .from(checkIns)
                .where(
                    and(
                        eq(checkIns.userId, input.userId),
                        eq(checkIns.eventId, input.eventId)
                    )
                )
                .limit(1);

            if (checkInRecord.length === 0) {
                return { isCheckedIn: false, checkInTime: null };
            }

            return {
                isCheckedIn: true,
                checkInTime: checkInRecord[0].checkInTime,
            };
        }),

    getEventCheckInCounts: adminProcedure
        .input(getEventCheckInCountSchema)
        .query(async ({ input }) => {
            const checkInCounts = await databaseClient
                .select({
                    eventId: events.id,
                    eventTitle: events.title,
                    eventType: events.eventType,
                    startDate: events.startDate,
                    checkInCount: count(usersTable.id),
                })
                .from(events)
                .leftJoin(checkIns, eq(events.id, checkIns.eventId))
                .leftJoin(
                    usersTable,
                    and(
                        eq(usersTable.id, checkIns.userId),
                        notInArray(
                            usersTable.userRole,
                            ADMIN_ROLES_EXCLUDED_FROM_STATS
                        )
                    )
                )
                .where(
                    and(
                        eq(events.hackathonId, input.hackathonId),
                        eq(events.hasCheckIn, true)
                    )
                )
                .groupBy(
                    events.id,
                    events.title,
                    events.eventType,
                    events.startDate
                )
                .orderBy(asc(events.startDate));

            return checkInCounts;
        }),

    /** Distinct hackers with any check-in in the time range (excluding admin accounts). */
    getUniqueHackersInRange: adminProcedure
        .input(getUniqueHackersInRangeSchema)
        .query(async ({ input }) => {
            const filters = [
                eq(events.hackathonId, input.hackathonId),
                eq(events.hasCheckIn, true),
                notInArray(
                    usersTable.userRole,
                    ADMIN_ROLES_EXCLUDED_FROM_STATS
                ),
            ];

            if (input.from) {
                filters.push(gte(checkIns.checkInTime, input.from));
            }
            if (input.to) {
                filters.push(lte(checkIns.checkInTime, input.to));
            }

            const [row] = await databaseClient
                .select({
                    uniqueHackers: countDistinct(checkIns.userId),
                    checkIns: count(checkIns.userId),
                })
                .from(checkIns)
                .innerJoin(events, eq(events.id, checkIns.eventId))
                .innerJoin(usersTable, eq(usersTable.id, checkIns.userId))
                .where(and(...filters));

            return {
                uniqueHackers: Number(row?.uniqueHackers ?? 0),
                checkIns: Number(row?.checkIns ?? 0),
                from: input.from ?? null,
                to: input.to ?? null,
            };
        }),
});
