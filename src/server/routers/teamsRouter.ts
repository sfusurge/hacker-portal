import { databaseClient } from '@/db/client';
import {
    joinTeamSchema,
    leaveTeamSchema,
    members,
    members as membersTable,
} from '@/db/schema/members';
import {
    createTeamSchema,
    getCurrentTeamSchema,
    teams,
} from '@/db/schema/teams';
import { applications } from '@/db/schema/applications';
import { checkIns } from '@/db/schema/checkIn';
import { devpostProjects } from '@/db/schema/devpostProjects';
import { events } from '@/db/schema/events';
import {
    eq,
    and,
    getTableColumns,
    asc,
    max,
    TablesRelationalConfig,
    sql,
    inArray,
    notInArray,
    count,
} from 'drizzle-orm';
import {
    BadRequestError,
    InternalServerError,
    ResourceNotFoundError,
} from '../exceptions';
import { adminProcedure, protectedProcedure, router } from '../trpc';
import { user } from '@/db/schema/users/users';
import { PgQueryResultHKT, PgTransaction } from 'drizzle-orm/pg-core';

import { user as userTable, UserRoleEnum } from '@/db/schema/users/users';

import { getSixDigitId, teamRNGParams } from '@/lib/PRNG/LCG';
import { z } from 'zod';
import { deleteFileFromVercel } from '@/lib/blobs';
import { getSession } from '@/auth/auth';
import slugify from '@/utils/slugify';
import { submissions } from '@/db/schema/submissions';

export const teamsRouter = router({
    createTeam: protectedProcedure
        .input(createTeamSchema)
        .mutation(async ({ input, ctx }) => {
            const team = await databaseClient.transaction(async (tx) => {
                await checkIfUserInExistingTeam(
                    tx,
                    ctx.user.id,
                    input.hackathonId
                );

                const [row] = await tx
                    .select({ nextId: max(teams.id) })
                    .from(teams);
                const index = (row?.nextId ?? 0) + 1;

                const displayId = getSixDigitId(index, teamRNGParams);

                const [team] = await tx
                    .insert(teams)
                    .values({
                        hackathonId: input.hackathonId,
                        name: input.name,
                        teamPictureUrl: input.teamPictureUrl,
                        createdBy: ctx.user.id,
                        displayId,
                    })
                    .returning();

                // team creator join their new team
                const members = await tx
                    .insert(membersTable)
                    .values({
                        teamId: team.id,
                        userId: ctx.user.id,
                    })
                    .returning();

                return {
                    ...team,
                    members,
                };
            });

            return team;
        }),

    /**
     * Join team via the 6 digit display id of the team.
     * Display id is a string of 6 characters.
     */
    joinTeam: protectedProcedure
        .input(joinTeamSchema)
        .mutation(async ({ input, ctx }) => {
            const { teamDisplayId: _teamDisplayId } = input;
            const userId = ctx.user.id;

            const team = await databaseClient.transaction(async (tx) => {
                // get team info
                const [team] = await tx
                    .select({
                        teamId: teams.id,
                        name: teams.name,
                        hackathonId: teams.hackathonId,
                        maxMembersCount: teams.maxMembersCount,
                        displayId: teams.displayId,
                    })
                    .from(teams)
                    .where(eq(teams.displayId, _teamDisplayId));

                if (!team) {
                    throw new ResourceNotFoundError({
                        id: _teamDisplayId,
                        resourceType: 'team',
                    });
                }

                const { hackathonId, maxMembersCount, teamId } = team;

                const members = await tx
                    .select({ count: membersTable.userId })
                    .from(membersTable)
                    .where(eq(membersTable.teamId, teamId))
                    .for('update');

                if (members.length >= maxMembersCount) {
                    throw new BadRequestError(
                        `Team ${_teamDisplayId} already has ${members.length} members`
                    );
                }

                await checkIfUserInExistingTeam(tx, userId, hackathonId);

                await tx.insert(membersTable).values({
                    teamId: teamId,
                    userId: userId,
                });

                return team;
            });

            return team;
        }),

    /**
     * returns the team the current login user belongs to.
     *
     * returns null the user is not in a team yet.
     *
     * return includes team info, team members, and team display id(6 digits)
     */
    getCurrentTeam: protectedProcedure
        .input(getCurrentTeamSchema)
        .query(async ({ input, ctx }) => {
            const [team] = await databaseClient
                .select({
                    ...getTableColumns(teams),
                })
                .from(teams)
                .innerJoin(
                    membersTable,
                    and(
                        eq(membersTable.teamId, teams.id),
                        eq(membersTable.userId, ctx.user.id)
                    )
                )
                .where(eq(teams.hackathonId, input.hackathonId))
                // Order by joined date
                .orderBy(asc(membersTable.createdAt))
                .limit(1);

            if (!team) {
                return null;
            }

            const members = await databaseClient
                .select({
                    userId: membersTable.userId,
                    firstName: userTable.firstName,
                    lastName: userTable.lastName,
                    email: userTable.email,
                    image: userTable.image,
                    currentStatus: applications.currentStatus,
                })
                .from(membersTable)
                .innerJoin(userTable, eq(userTable.id, membersTable.userId))
                .leftJoin(
                    applications,
                    and(
                        eq(applications.userId, membersTable.userId),
                        eq(applications.hackathonId, input.hackathonId)
                    )
                )
                .where(eq(membersTable.teamId, team.id));

            return {
                ...team,
                members,
            };
        }),

    /**
     * Leave the team user is currently in, using the internal team id. (NOT, the 6 digit id.)
     */
    leaveTeam: protectedProcedure
        .input(leaveTeamSchema)
        .mutation(async ({ input, ctx }) => {
            const teamPictureUrl = await databaseClient.transaction(
                async (tx) => {
                    await tx
                        .delete(membersTable)
                        .where(
                            and(
                                eq(membersTable.teamId, input.teamId),
                                eq(membersTable.userId, ctx.user.id)
                            )
                        );

                    const members = await tx
                        .select({ teamId: membersTable.teamId })
                        .from(membersTable)
                        .where(eq(membersTable.teamId, input.teamId));

                    if (members.length === 0) {
                        const [team] = await tx
                            .delete(teams)
                            .where(eq(teams.id, input.teamId))
                            .returning();

                        return team?.teamPictureUrl ?? null;
                    }

                    return null;
                }
            );

            if (teamPictureUrl) {
                console.log(
                    `Last member left the team, removing ${teamPictureUrl} from blob storage`
                );

                try {
                    await deleteFileFromVercel({ key: teamPictureUrl });
                } catch (error) {
                    console.error(
                        `Failed to delete team picture ${teamPictureUrl} from blob storage:`,
                        error
                    );
                }
            }

            return true;
        }),

    getTeamByDisplayId: protectedProcedure
        .input(
            z.object({
                teamDisplayId: z.string().length(6),
            })
        )
        .query(async ({ input }) => {
            const [team] = await databaseClient
                .select({
                    ...getTableColumns(teams),
                })
                .from(teams)
                .where(eq(teams.displayId, input.teamDisplayId))
                .limit(1);

            if (!team) {
                // team with this display id is not found
                throw new ResourceNotFoundError({
                    id: input.teamDisplayId,
                    resourceType: 'team',
                });
            }

            const members = await databaseClient
                .select({
                    userId: membersTable.userId,
                    firstName: user.firstName,
                    lastName: user.lastName,
                })
                .from(membersTable)
                .innerJoin(user, eq(user.id, membersTable.userId))
                .where(eq(membersTable.teamId, team.id));

            return {
                ...team,
                members,
            };
        }),

    /**
     * Get a team by its internal team ID, including its members.
     */
    getTeamById: protectedProcedure
        .input(
            z.object({
                teamId: z.number().int(),
            })
        )
        .query(async ({ input }) => {
            const [team] = await databaseClient
                .select({
                    ...getTableColumns(teams),
                })
                .from(teams)
                .where(eq(teams.id, input.teamId))
                .limit(1);

            if (!team) {
                throw new ResourceNotFoundError({
                    id: input.teamId,
                    resourceType: 'team',
                });
            }

            const members = await databaseClient
                .select({
                    userId: membersTable.userId,
                    firstName: userTable.firstName,
                    lastName: userTable.lastName,
                    image: userTable.image,
                })
                .from(membersTable)
                .innerJoin(userTable, eq(userTable.id, membersTable.userId))
                .where(eq(membersTable.teamId, team.id));

            return {
                ...team,
                members,
            };
        }),

    getTeams: adminProcedure
        .input(
            z.object({
                hackathonId: z.number().int().optional(),
            })
        )
        .query(async ({ input }) => {
            return getTeamsWithMemberCounts(input.hackathonId ?? -1);
        }),

    getTeamsWithMemberCountWithProject: adminProcedure
        .input(
            z.object({
                hackathonId: z.number().int().optional(),
            })
        )
        .query(async ({ input }) => {
            return getTeamsWithCountWithProject(input.hackathonId ?? -1);
        }),

    getTeamsForAdmin: adminProcedure
        .input(z.object({ hackathonId: z.number().int() }))
        .query(async ({ input }) => {
            const teamRows = await databaseClient
                .select({
                    id: teams.id,
                    name: teams.name,
                    displayId: teams.displayId,
                    maxMembersCount: teams.maxMembersCount,
                })
                .from(teams)
                .where(eq(teams.hackathonId, input.hackathonId))
                .orderBy(asc(teams.name), asc(teams.id));

            const memberRows = await databaseClient
                .select({
                    teamId: membersTable.teamId,
                    userId: userTable.id,
                    firstName: userTable.firstName,
                    lastName: userTable.lastName,
                    email: userTable.email,
                })
                .from(membersTable)
                .innerJoin(teams, eq(teams.id, membersTable.teamId))
                .innerJoin(userTable, eq(userTable.id, membersTable.userId))
                .where(eq(teams.hackathonId, input.hackathonId))
                .orderBy(asc(membersTable.createdAt), asc(userTable.id));

            const projectRows = await databaseClient
                .select({
                    id: devpostProjects.id,
                    teamId: devpostProjects.teamId,
                    title: devpostProjects.title,
                    submissionUrl: devpostProjects.submissionUrl,
                    tracks: devpostProjects.tracks,
                    kind: devpostProjects.kind,
                })
                .from(devpostProjects)
                .where(eq(devpostProjects.hackathonId, input.hackathonId))
                .orderBy(asc(devpostProjects.id));
            // return a list of teams, each team has its own members and projects list
            return teamRows.map((team) => ({
                ...team,
                members: memberRows.filter((m) => m.teamId === team.id),
                projects: projectRows.filter((p) => p.teamId === team.id),
            }));
        }),

    // get the hackers who checked but are not on a team
    getUnassignedHackers: adminProcedure
        .input(z.object({ hackathonId: z.number().int() }))
        .query(async ({ input }) => {
            const usersOnTeams = databaseClient
                .select({ userId: membersTable.userId })
                .from(membersTable)
                .innerJoin(teams, eq(teams.id, membersTable.teamId))
                .where(eq(teams.hackathonId, input.hackathonId));

            return databaseClient
                .selectDistinct({
                    userId: userTable.id,
                    firstName: userTable.firstName,
                    lastName: userTable.lastName,
                    email: userTable.email,
                })
                .from(checkIns)
                .innerJoin(events, eq(events.id, checkIns.eventId))
                .innerJoin(userTable, eq(userTable.id, checkIns.userId))
                .where(
                    and(
                        eq(events.hackathonId, input.hackathonId),
                        eq(userTable.userRole, UserRoleEnum.user),
                        notInArray(userTable.id, usersOnTeams)
                    )
                )
                .orderBy(asc(userTable.firstName), asc(userTable.id));
        }),

    // add, move, or remove a hacker. if teamId is null it removes them from their team
    setUserTeam: adminProcedure
        .input(
            z.object({
                hackathonId: z.number().int(),
                userId: z.number().int(),
                teamId: z.number().int().nullable(),
            })
        )
        .mutation(async ({ input }) => {
            const { hackathonId, userId, teamId } = input;

            await databaseClient.transaction(async (tx) => {
                const [existingUser] = await tx
                    .select({ id: userTable.id })
                    .from(userTable)
                    .where(eq(userTable.id, userId))
                    .for('update');

                if (!existingUser) {
                    throw new ResourceNotFoundError({
                        id: userId,
                        resourceType: 'user',
                    });
                }

                if (teamId !== null) {
                    const [team] = await tx
                        .select({ maxMembersCount: teams.maxMembersCount })
                        .from(teams)
                        .where(
                            and(
                                eq(teams.id, teamId),
                                eq(teams.hackathonId, hackathonId)
                            )
                        )
                        .for('update');

                    if (!team) {
                        throw new ResourceNotFoundError({
                            id: teamId,
                            resourceType: 'team',
                        });
                    }

                    const teamMembers = await tx
                        .select({ userId: membersTable.userId })
                        .from(membersTable)
                        .where(eq(membersTable.teamId, teamId));

                    const otherMembers = teamMembers.filter(
                        (member) => member.userId !== userId
                    );

                    if (otherMembers.length >= team.maxMembersCount) {
                        throw new BadRequestError(
                            `Team is full (max ${team.maxMembersCount} members)`
                        );
                    }
                }

                // remove them from their curr team in this hackathon
                const hackathonTeamIds = tx
                    .select({ id: teams.id })
                    .from(teams)
                    .where(eq(teams.hackathonId, hackathonId));

                await tx
                    .delete(membersTable)
                    .where(
                        and(
                            eq(membersTable.userId, userId),
                            inArray(membersTable.teamId, hackathonTeamIds)
                        )
                    );

                if (teamId !== null) {
                    await tx.insert(membersTable).values({ teamId, userId });
                }
            });

            return { userId, teamId };
        }),

    // allow admin to fix a Devpost project's tracks and software/hardware kind
    updateProject: adminProcedure
        .input(
            z.object({
                projectId: z.number().int(),
                tracks: z.array(z.string().trim().min(1).max(512)),
                kind: z.enum(['software', 'hardware']),
            })
        )
        .mutation(async ({ input }) => {
            const [project] = await databaseClient
                .update(devpostProjects)
                .set({
                    tracks: input.tracks,
                    kind: input.kind,
                    updatedAt: new Date(),
                })
                .where(eq(devpostProjects.id, input.projectId))
                .returning();

            if (!project) {
                throw new ResourceNotFoundError({
                    id: input.projectId,
                    resourceType: 'project',
                });
            }

            return project;
        }),

    resolveTeamIdentifier: protectedProcedure
        .input(
            z.object({
                identifier: z.string(),
                hackathonId: z.number().int(),
            })
        )
        .query(async ({ input }) => {
            const { identifier, hackathonId } = input;
            const normalizedIdentifier = slugify(identifier);

            const numericId = Number.parseInt(identifier, 10);
            if (!Number.isNaN(numericId)) {
                const team = await getTeamRowByHackathonId(
                    numericId,
                    hackathonId
                );
                if (team) {
                    return team;
                }
            }

            if (identifier.length === 6) {
                const [team] = await databaseClient
                    .select({
                        ...getTableColumns(teams),
                    })
                    .from(teams)
                    .where(
                        and(
                            eq(teams.displayId, identifier),
                            eq(teams.hackathonId, hackathonId)
                        )
                    )
                    .limit(1);

                if (team) {
                    return team;
                }
            }

            const teamNames = await databaseClient
                .select({
                    id: teams.id,
                    name: teams.name,
                })
                .from(teams)
                .where(eq(teams.hackathonId, hackathonId));

            const slugMatch = teamNames.find(
                (team) => slugify(team.name) === normalizedIdentifier
            );

            if (slugMatch) {
                const team = await getTeamRowByHackathonId(
                    slugMatch.id,
                    hackathonId
                );
                if (team) {
                    return team;
                }
            }

            throw new ResourceNotFoundError({
                id: identifier,
                resourceType: 'team',
            });
        }),
});

async function getTeamRowByHackathonId(teamId: number, hackathonId: number) {
    const [team] = await databaseClient
        .select({
            ...getTableColumns(teams),
        })
        .from(teams)
        .where(and(eq(teams.id, teamId), eq(teams.hackathonId, hackathonId)))
        .limit(1);

    return team ?? null;
}

async function checkIfUserInExistingTeam<
    T extends PgQueryResultHKT,
    V extends TablesRelationalConfig,
>(
    tx: PgTransaction<T, Record<string, unknown>, V>,
    userId: number,
    hackathonId: number
): Promise<void> {
    const userTeams = await tx
        .select({ teamId: teams.id })
        .from(teams)
        .innerJoin(
            membersTable,
            and(
                eq(membersTable.teamId, teams.id),
                eq(membersTable.userId, userId)
            )
        )
        .where(eq(teams.hackathonId, hackathonId))
        .for('update');

    if (userTeams.length >= 1) {
        const [existingTeam] = userTeams;

        throw new BadRequestError(
            `user ${userId} has already joined another team ${existingTeam.teamId}`
        );
    }
}

export async function getTeamData(tid: number) {
    const memberIds = await getMemberIds(tid);

    if (!memberIds || memberIds.length === 0) {
        return [];
    }

    const memberEmails = await databaseClient
        .select({ email: user.email })
        .from(user)
        .where(inArray(user.id, memberIds));

    return memberEmails;
}

export async function getMemberIds(tid: number): Promise<number[]> {
    const session = await getSession();

    if (!session || !session.user || !session.user.email) {
        return [];
    }

    const dbMembers = await databaseClient
        .select({ userId: members.userId })
        .from(members)
        .where(eq(members.teamId, tid));

    return dbMembers.map((m) => m.userId);
}

export async function getTeamsWithMemberCounts(hackathonId: number) {
    let query = databaseClient
        .select({
            id: teams.id,
            teamName: teams.name,
            hackathonId: teams.hackathonId,
            displayId: teams.displayId,
            teamPictureUrl: teams.teamPictureUrl,
            createdBy: teams.createdBy,
            createdAt: teams.createdAt,
            maxMembersCount: teams.maxMembersCount,
        })
        .from(teams);

    if (hackathonId) {
        query = query.where(eq(teams.hackathonId, hackathonId)) as typeof query;
    }

    const allTeams = await query.orderBy(asc(teams.name));

    const teamsWithMemberCount = await Promise.all(
        allTeams.map(async (team) => {
            const members = await databaseClient
                .select({ count: sql<number>`count(*)` })
                .from(membersTable)
                .where(eq(membersTable.teamId, team.id));

            return {
                ...team,
                memberCount: members[0]?.count || 0,
            };
        })
    );

    return teamsWithMemberCount;
}

export async function getTeamsWithCountWithProject(hackathonId: number) {
    let countSubQuery = databaseClient
        .selectDistinctOn([members.teamId], {
            teamId: members.teamId,
            members: sql<number>`count(*)`.as('memberCount'),
        })
        .from(members)
        .groupBy(members.teamId)
        .as('subquery');

    let query = await databaseClient
        .select({
            id: teams.id,
            teamName: teams.name,
            hackathonId: teams.hackathonId,
            displayId: teams.displayId,
            teamPictureUrl: teams.teamPictureUrl,
            createdBy: teams.createdBy,
            createdAt: teams.createdAt,
            maxMembersCount: teams.maxMembersCount,
            members: countSubQuery.members,
            submission: submissions.response,
        })
        .from(teams)
        .innerJoin(submissions, eq(teams.id, submissions.teamId))
        .innerJoin(countSubQuery, eq(countSubQuery.teamId, teams.id));

    return query;
}
