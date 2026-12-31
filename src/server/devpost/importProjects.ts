import { databaseClient } from '@/db/client';
import { checkIns } from '@/db/schema/checkIn';
import { devpostProjects } from '@/db/schema/devpostProjects';
import { events } from '@/db/schema/events';
import { members } from '@/db/schema/members';
import { teams } from '@/db/schema/teams';
import { user } from '@/db/schema/users/users';
import {
    devpostImportResultSchema,
    type DevpostImportProject,
    type DevpostImportResult,
    type DevpostImportInput,
    type DevpostProjectImportResult,
    type DevpostSeatMatchResult,
} from '@/lib/devpost/importContract';
import {
    matchMemberSeats,
    type CheckedInPortalUser,
} from '@/lib/devpost/matchMemberSeat';
import { getSixDigitId, teamRNGParams } from '@/lib/PRNG/LCG';
import { TRPCError } from '@trpc/server';
import { and, count, eq, inArray, isNotNull, sql } from 'drizzle-orm';

const DEFAULT_TEAM_MEMBER_LIMIT = 4;

type TeamMembership = {
    userId: number;
    teamId: number;
    teamName: string;
    maxMembersCount: number;
};

function unique(values: number[]): number[] {
    return [...new Set(values)];
}

function issue(code: string, message: string) {
    return { code, message };
}

function teamNameFor(project: DevpostImportProject): string {
    const name = project.teamName ?? project.title;
    return Array.from(name.trim()).slice(0, 256).join('') || 'Devpost team';
}

function matchProjectSeats(
    project: DevpostImportProject,
    checkedInUsers: CheckedInPortalUser[]
): DevpostSeatMatchResult[] {
    const matches = matchMemberSeats(project.memberSeats, checkedInUsers);
    const matchCounts = new Map<number, number>();
    for (const result of matches) {
        if (result.status === 'matched') {
            matchCounts.set(
                result.userId,
                (matchCounts.get(result.userId) ?? 0) + 1
            );
        }
    }

    return matches.map((result) =>
        result.status === 'matched' && (matchCounts.get(result.userId) ?? 0) > 1
            ? {
                  status: 'exception',
                  seat: result.seat,
                  code: 'duplicate_member_seat',
                  candidateUserIds: [result.userId],
              }
            : result
    );
}

async function getCheckedInUsers(
    input: DevpostImportInput
): Promise<CheckedInPortalUser[]> {
    const [event] = await databaseClient
        .select({
            hackathonId: events.hackathonId,
            hasCheckIn: events.hasCheckIn,
        })
        .from(events)
        .where(eq(events.id, input.checkInEventId))
        .limit(1);

    if (!event) {
        throw new TRPCError({
            code: 'NOT_FOUND',
            message: 'Check-in event not found.',
        });
    }
    if (event.hackathonId !== input.hackathonId || !event.hasCheckIn) {
        throw new TRPCError({
            code: 'BAD_REQUEST',
            message: 'Choose a check-in event that belongs to this hackathon.',
        });
    }

    return databaseClient
        .select({
            userId: user.id,
            email: user.email,
            firstName: user.firstName,
            lastName: user.lastName,
        })
        .from(checkIns)
        .innerJoin(user, eq(user.id, checkIns.userId))
        .where(eq(checkIns.eventId, input.checkInEventId));
}

async function importOneProject(
    input: DevpostImportInput,
    project: DevpostImportProject,
    seatResults: DevpostSeatMatchResult[]
): Promise<DevpostProjectImportResult> {
    return databaseClient.transaction(async (tx) => {
        const [existingProject] = await tx
            .select()
            .from(devpostProjects)
            .where(
                and(
                    eq(devpostProjects.hackathonId, input.hackathonId),
                    eq(devpostProjects.submissionUrl, project.submissionUrl)
                )
            )
            .limit(1);
        const matchedUserIds = unique(
            seatResults.flatMap((result) =>
                result.status === 'matched' ? [result.userId] : []
            )
        );

        if (matchedUserIds.length > 0) {
            await tx
                .select({ id: user.id })
                .from(user)
                .where(inArray(user.id, matchedUserIds))
                .for('update');
        }

        const memberships: TeamMembership[] =
            matchedUserIds.length > 0
                ? await tx
                      .select({
                          userId: members.userId,
                          teamId: teams.id,
                          teamName: teams.name,
                          maxMembersCount: teams.maxMembersCount,
                      })
                      .from(members)
                      .innerJoin(teams, eq(teams.id, members.teamId))
                      .where(
                          and(
                              eq(teams.hackathonId, input.hackathonId),
                              inArray(members.userId, matchedUserIds)
                          )
                      )
                      .for('update')
                : [];

        const existingProjectTeamId = existingProject?.teamId ?? null;
        const memberTeamIds = unique(
            memberships.map((membership) => membership.teamId)
        );
        const issueList: ReturnType<typeof issue>[] = [];
        let membershipChanged = false;
        let teamId: number | null = existingProjectTeamId;
        let resolvedTeamName: string | null = null;
        let teamResolution: DevpostProjectImportResult['teamResolution'] =
            'unlinked';

        const isSplitAcrossTeams =
            memberTeamIds.length > 1 ||
            (existingProjectTeamId !== null &&
                memberTeamIds.some((id) => id !== existingProjectTeamId));

        if (isSplitAcrossTeams) {
            teamResolution = 'conflict';
            issueList.push(
                issue(
                    'members_split_across_teams',
                    'Matched members belong to different portal teams.'
                )
            );
        } else {
            const targetTeamId =
                existingProjectTeamId ?? memberTeamIds[0] ?? null;
            if (targetTeamId !== null) {
                const [targetTeam] = await tx
                    .select({
                        id: teams.id,
                        name: teams.name,
                        maxMembersCount: teams.maxMembersCount,
                    })
                    .from(teams)
                    .where(
                        and(
                            eq(teams.id, targetTeamId),
                            eq(teams.hackathonId, input.hackathonId)
                        )
                    )
                    .limit(1);
                if (!targetTeam) {
                    throw new TRPCError({
                        code: 'CONFLICT',
                        message:
                            'Existing project team is not part of this hackathon.',
                    });
                }

                const currentMemberIds = memberships
                    .filter((membership) => membership.teamId === targetTeamId)
                    .map((membership) => membership.userId);
                const membersToAdd = matchedUserIds.filter(
                    (userId) => !currentMemberIds.includes(userId)
                );
                const [memberCountRow] = await tx
                    .select({ memberCount: count() })
                    .from(members)
                    .where(eq(members.teamId, targetTeamId));
                const canAddMembers =
                    Number(memberCountRow?.memberCount ?? 0) +
                        membersToAdd.length <=
                    targetTeam.maxMembersCount;

                teamId = targetTeamId;
                resolvedTeamName = targetTeam.name;
                teamResolution = 'existing_team';

                if (matchedUserIds.length === 0) {
                    issueList.push(
                        issue(
                            'no_matched_members',
                            'No member seats matched checked-in portal accounts.'
                        )
                    );
                } else if (canAddMembers && membersToAdd.length > 0) {
                    await tx.insert(members).values(
                        membersToAdd.map((userId) => ({
                            teamId: targetTeamId,
                            userId,
                        }))
                    );
                    membershipChanged = true;
                } else if (!canAddMembers) {
                    issueList.push(
                        issue(
                            'team_capacity_exceeded',
                            'Matched members do not fit within the portal team limit.'
                        )
                    );
                }
            } else if (matchedUserIds.length === 0) {
                teamResolution = 'unlinked';
                issueList.push(
                    issue(
                        'no_matched_members',
                        'No member seats matched checked-in portal accounts.'
                    )
                );
            } else if (matchedUserIds.length <= DEFAULT_TEAM_MEMBER_LIMIT) {
                const [lastTeam] = await tx
                    .select({ id: sql<number>`coalesce(max(${teams.id}), 0)` })
                    .from(teams);
                const [createdTeam] = await tx
                    .insert(teams)
                    .values({
                        hackathonId: input.hackathonId,
                        name: teamNameFor(project),
                        createdBy: matchedUserIds[0],
                        displayId: getSixDigitId(
                            Number(lastTeam?.id ?? 0) + 1,
                            teamRNGParams
                        ),
                    })
                    .returning({ id: teams.id, name: teams.name });
                await tx.insert(members).values(
                    matchedUserIds.map((userId) => ({
                        teamId: createdTeam.id,
                        userId,
                    }))
                );
                membershipChanged = true;
                teamId = createdTeam.id;
                resolvedTeamName = createdTeam.name;
                teamResolution = 'created_team';
            } else {
                issueList.push(
                    issue(
                        'team_capacity_exceeded',
                        'Matched members exceed the portal team limit.'
                    )
                );
            }
        }

        const tracks =
            project.tracks.length > 0
                ? project.tracks
                : (existingProject?.tracks ?? []);
        const kind = project.kind;
        const projectChanged =
            membershipChanged ||
            !existingProject ||
            existingProject.title !== project.title ||
            existingProject.teamId !== teamId ||
            existingProject.kind !== kind ||
            JSON.stringify(existingProject.tracks) !== JSON.stringify(tracks);
        const action = !existingProject
            ? 'created'
            : projectChanged
              ? 'updated'
              : 'unchanged';

        if (projectChanged) {
            await tx
                .insert(devpostProjects)
                .values({
                    hackathonId: input.hackathonId,
                    teamId,
                    title: project.title,
                    submissionUrl: project.submissionUrl,
                    tracks,
                    kind,
                })
                .onConflictDoUpdate({
                    target: [
                        devpostProjects.hackathonId,
                        devpostProjects.submissionUrl,
                    ],
                    targetWhere: isNotNull(devpostProjects.submissionUrl),
                    set: {
                        teamId,
                        title: project.title,
                        tracks,
                        kind,
                        updatedAt: new Date(),
                    },
                });
        }

        const hasSeatExceptions = seatResults.some(
            (result) => result.status === 'exception'
        );
        return {
            sourceRow: project.sourceRow,
            title: project.title,
            submissionUrl: project.submissionUrl,
            status:
                hasSeatExceptions || issueList.length > 0
                    ? 'needs_review'
                    : 'imported',
            action,
            teamId,
            teamName: resolvedTeamName,
            teamResolution,
            tracks,
            kind,
            seatResults,
            issues: issueList,
        };
    });
}

export async function importDevpostProjects(
    input: DevpostImportInput
): Promise<DevpostImportResult> {
    const checkedInUsers = await getCheckedInUsers(input);
    const projects: DevpostProjectImportResult[] = [];

    for (const project of input.projects) {
        const seatResults = matchProjectSeats(project, checkedInUsers);
        try {
            projects.push(await importOneProject(input, project, seatResults));
        } catch {
            projects.push({
                sourceRow: project.sourceRow,
                title: project.title,
                submissionUrl: project.submissionUrl,
                status: 'needs_review',
                action: 'failed',
                teamId: null,
                teamName: null,
                teamResolution: 'conflict',
                tracks: project.tracks,
                kind: project.kind,
                seatResults,
                issues: [
                    issue(
                        'import_failed',
                        'Import failed for this project; other projects continued.'
                    ),
                ],
            });
        }
    }

    return devpostImportResultSchema.parse({
        projects,
        summary: {
            created: projects.filter((project) => project.action === 'created')
                .length,
            updated: projects.filter((project) => project.action === 'updated')
                .length,
            unchanged: projects.filter(
                (project) => project.action === 'unchanged'
            ).length,
            needsReview: projects.filter(
                (project) => project.status === 'needs_review'
            ).length,
            failed: projects.filter((project) => project.action === 'failed')
                .length,
        },
    });
}
