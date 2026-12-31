import { createCaller } from '@/server/appRouter';
import { mockCaller } from '../utils/mocks';
import {
    TEST_EMAIL,
    TEST_FIRST_NAME,
    TEST_HACKATHON_END_DATE,
    TEST_HACKATHON_NAME,
    TEST_HACKATHON_START_DATE,
    TEST_HACKING_START,
    TEST_LAST_NAME,
} from '../utils';
import { BadRequestError, ResourceNotFoundError } from '@/server/exceptions';
import { getUserData } from '@/server/auth/sessionUser';
import { databaseClient } from '@/db/client';
import { checkIns } from '@/db/schema/checkIn';
import { devpostProjects } from '@/db/schema/devpostProjects';
import { events } from '@/db/schema/events';

describe('teams routes tests', () => {
    const trpcClient = createCaller({});

    let hackathon: Awaited<
        ReturnType<typeof trpcClient.hackathons.addHackathon>
    >;

    let user: Awaited<ReturnType<typeof mockCaller>>;

    beforeEach(async () => {
        user = await mockCaller(trpcClient);

        hackathon = await trpcClient.hackathons.addHackathon({
            name: TEST_HACKATHON_NAME,
            startDate: TEST_HACKATHON_START_DATE,
            endDate: TEST_HACKATHON_END_DATE,
            hackingStart: TEST_HACKING_START,
        });
    });

    afterEach(() => {
        vi.clearAllMocks();
    });

    it('when user create team, write to both teams and members table', async () => {
        const team = await trpcClient.teams.createTeam({
            hackathonId: hackathon.id,
            name: 'Test team',
        });

        assert.isNotNull(team);

        const currentTeam = await trpcClient.teams.getCurrentTeam({
            hackathonId: hackathon.id,
        });

        assert.isNotNull(currentTeam);
        assert.equal(currentTeam?.id, team.id);
        assert.equal(currentTeam?.members.length, 1);

        const [member] = currentTeam!.members;
        assert.equal(member.userId, user!.id);
        assert.equal(member.firstName, TEST_FIRST_NAME);
        assert.equal(member.lastName, TEST_LAST_NAME);
    });

    it('when team is full, throws BadRequestError', async () => {
        const team = await trpcClient.teams.createTeam({
            hackathonId: hackathon.id,
            name: 'Test team',
        });

        for (const i of [1, 2, 3]) {
            await mockCaller(trpcClient, {
                email: `bingchilling${i}@surge.com`,
                firstName: `bing${i}`,
                lastName: 'chilling',
            });

            await trpcClient.teams.joinTeam({ teamDisplayId: team.displayId });
        }

        await mockCaller(trpcClient, {
            email: 'notchilling@surge.com',
            firstName: 'not',
            lastName: 'chilling',
        });

        await expect(
            trpcClient.teams.joinTeam({ teamDisplayId: team.displayId })
        ).rejects.toThrowError(BadRequestError);
    });

    it('when user is already in a team in a DIFFERENT hackathon, creatTeam works', async () => {
        const hackathon2 = await trpcClient.hackathons.addHackathon({
            name: 'Hackathon 2',
            startDate: TEST_HACKATHON_START_DATE,
            endDate: TEST_HACKATHON_END_DATE,
            hackingStart: TEST_HACKING_START,
        });

        await expect(
            trpcClient.teams.createTeam({
                hackathonId: hackathon.id,
                name: 'team 1 / hackathon 1',
            })
        ).resolves.not.toBeNull();

        await expect(
            trpcClient.teams.createTeam({
                hackathonId: hackathon2.id,
                name: 'team 1 / hackathon 2',
            })
        ).resolves.not.toBeNull();
    });

    it('when user is already in a team in a DIFFERENT hackathon, joinTeam works', async () => {
        const hackathon2 = await trpcClient.hackathons.addHackathon({
            name: 'Hackathon 2',
            startDate: TEST_HACKATHON_START_DATE,
            endDate: TEST_HACKATHON_END_DATE,
            hackingStart: TEST_HACKING_START,
        });

        const team1 = await trpcClient.teams.createTeam({
            hackathonId: hackathon.id,
            name: 'team 1 / hackathon 1',
        });

        await mockCaller(trpcClient, { email: 'user2@surge.com' });

        await trpcClient.teams.createTeam({
            hackathonId: hackathon2.id,
            name: 'team 1 / hackathon 2',
        });

        await expect(
            trpcClient.teams.joinTeam({ teamDisplayId: team1.displayId })
        ).resolves.not.toBeNull();
    });

    it('when user is already in a team, createTeam throw BadRequestError', async () => {
        await trpcClient.teams.createTeam({
            hackathonId: hackathon.id,
            name: 'Test team',
        });

        await expect(
            trpcClient.teams.createTeam({
                hackathonId: hackathon.id,
                name: 'error team',
            })
        ).rejects.toThrowError(BadRequestError);
    });

    it('when user is already in a team, joinTeam throw BadRequestError', async () => {
        const team1 = await trpcClient.teams.createTeam({
            hackathonId: hackathon.id,
            name: 'Team 1',
        });

        await mockCaller(trpcClient, { email: 'user2@surge.com' });

        await trpcClient.teams.createTeam({
            hackathonId: hackathon.id,
            name: 'Team 2',
        });

        await expect(
            trpcClient.teams.joinTeam({
                teamDisplayId: team1.displayId,
            })
        ).rejects.toThrowError(BadRequestError);
    });

    it('when team is not found, throws ResourceNotFoundError', async () => {
        await expect(
            trpcClient.teams.joinTeam({ teamDisplayId: '999999' })
        ).rejects.toThrowError(ResourceNotFoundError);
    });

    it('when user leave team, getCurrentTeam does not return their info', async () => {
        const team = await trpcClient.teams.createTeam({
            hackathonId: hackathon.id,
            name: 'Test Team',
        });

        await mockCaller(trpcClient, {
            email: 'user2@surge.com',
        });

        await trpcClient.teams.joinTeam({ teamDisplayId: team.displayId });

        const currentTeam = await trpcClient.teams.getCurrentTeam({
            hackathonId: hackathon.id,
        });

        assert.isNotNull(currentTeam);
        assert.equal(currentTeam?.members.length, 2);

        await trpcClient.teams.leaveTeam({ teamId: team.id });

        const user2UpdatedTeam = await trpcClient.teams.getCurrentTeam({
            hackathonId: hackathon.id,
        });

        assert.isNull(user2UpdatedTeam);

        vi.mocked(getUserData, { partial: true }).mockResolvedValue({
            email: TEST_EMAIL,
            id: user!.id,
            displayId: user!.displayId,
        });

        const user1UpdatedTeam = await trpcClient.teams.getCurrentTeam({
            hackathonId: hackathon.id,
        });

        assert.equal(user1UpdatedTeam?.members.length, 1);
        assert.deepEqual(
            user1UpdatedTeam?.members.map(({ userId }) => userId),
            [user!.id]
        );
    });

    describe('admin team management', () => {
        // creates a user, logs in as them, and creates a team they belong to
        async function createTeamWithNewUser(name: string) {
            const member = await mockCaller(trpcClient, {
                email: `${name}@surge.com`,
            });
            const team = await trpcClient.teams.createTeam({
                hackathonId: hackathon.id,
                name,
            });
            return { team, userId: member!.id };
        }

        async function getMemberIdsByTeam() {
            const teams = await trpcClient.teams.getTeamsForAdmin({
                hackathonId: hackathon.id,
            });
            const result: Record<string, number[]> = {};
            for (const team of teams) {
                result[team.name] = team.members.map((m) => m.userId);
            }
            return result;
        }

        it('setUserTeam adds, moves, and removes a user', async () => {
            const a = await createTeamWithNewUser('A');
            const b = await createTeamWithNewUser('B');
            const hackathonId = hackathon.id;
            const userId = user!.id;

            await trpcClient.teams.setUserTeam({
                hackathonId,
                userId,
                teamId: a.team.id,
            });
            assert.deepEqual(await getMemberIdsByTeam(), {
                A: [a.userId, userId],
                B: [b.userId],
            });

            await trpcClient.teams.setUserTeam({
                hackathonId,
                userId,
                teamId: b.team.id,
            });
            assert.deepEqual(await getMemberIdsByTeam(), {
                A: [a.userId],
                B: [b.userId, userId],
            });

            // removing the last member keeps the empty team
            await trpcClient.teams.setUserTeam({
                hackathonId,
                userId: a.userId,
                teamId: null,
            });
            assert.deepEqual(await getMemberIdsByTeam(), {
                A: [],
                B: [b.userId, userId],
            });
        });

        it('setUserTeam rejects a full team and keeps the user on their old team', async () => {
            const full = await createTeamWithNewUser('Full');
            for (const i of [1, 2, 3]) {
                await mockCaller(trpcClient, { email: `full${i}@surge.com` });
                await trpcClient.teams.joinTeam({
                    teamDisplayId: full.team.displayId,
                });
            }
            const old = await createTeamWithNewUser('Old');

            await expect(
                trpcClient.teams.setUserTeam({
                    hackathonId: hackathon.id,
                    userId: old.userId,
                    teamId: full.team.id,
                })
            ).rejects.toThrowError(BadRequestError);

            const memberIds = await getMemberIdsByTeam();
            assert.deepEqual(memberIds['Old'], [old.userId]);
            assert.equal(memberIds['Full'].length, 4);
        });

        it('setUserTeam only affects the given hackathon', async () => {
            const hackathon2 = await trpcClient.hackathons.addHackathon({
                name: 'Hackathon 2',
                startDate: TEST_HACKATHON_START_DATE,
                endDate: TEST_HACKATHON_END_DATE,
                hackingStart: TEST_HACKING_START,
            });
            const a = await createTeamWithNewUser('A');

            await expect(
                trpcClient.teams.setUserTeam({
                    hackathonId: hackathon2.id,
                    userId: a.userId,
                    teamId: a.team.id,
                })
            ).rejects.toThrowError(ResourceNotFoundError);

            await trpcClient.teams.setUserTeam({
                hackathonId: hackathon2.id,
                userId: a.userId,
                teamId: null,
            });
            assert.deepEqual(await getMemberIdsByTeam(), { A: [a.userId] });
        });

        it('getUnassignedHackers lists checked-in hackers without a team once', async () => {
            const a = await createTeamWithNewUser('A');
            // never checks in so should not be listed
            await mockCaller(trpcClient, { email: 'absent@surge.com' });

            for (const title of ['Opening', 'Lunch']) {
                const [event] = await databaseClient
                    .insert(events)
                    .values({
                        hackathonId: hackathon.id,
                        title,
                        color: 'red',
                        startDate: TEST_HACKING_START,
                        endDate: TEST_HACKING_START,
                        location: 'SFU',
                    })
                    .returning();
                await databaseClient.insert(checkIns).values([
                    { eventId: event.id, userId: user!.id },
                    { eventId: event.id, userId: a.userId },
                ]);
            }

            const hackers = await trpcClient.teams.getUnassignedHackers({
                hackathonId: hackathon.id,
            });
            assert.deepEqual(
                hackers.map((h) => h.userId),
                [user!.id]
            );
        });

        it('updateProject changes the tracks and kind shown on the team', async () => {
            const a = await createTeamWithNewUser('A');
            const [project] = await databaseClient
                .insert(devpostProjects)
                .values({
                    hackathonId: hackathon.id,
                    teamId: a.team.id,
                    title: 'Robot',
                })
                .returning();
            assert.equal(project.kind, 'software');

            await trpcClient.teams.updateProject({
                projectId: project.id,
                tracks: ['Best Hardware'],
                kind: 'hardware',
            });

            const [team] = await trpcClient.teams.getTeamsForAdmin({
                hackathonId: hackathon.id,
            });
            assert.equal(team.projects[0].kind, 'hardware');
            assert.deepEqual(team.projects[0].tracks, ['Best Hardware']);
        });

        it('blocks non-admins', async () => {
            const a = await createTeamWithNewUser('A');
            const hackathonId = hackathon.id;
            await mockCaller(trpcClient, {
                email: 'hacker@surge.com',
                userRole: 'user',
            });

            const calls = [
                trpcClient.teams.getTeamsForAdmin({ hackathonId }),
                trpcClient.teams.getUnassignedHackers({ hackathonId }),
                trpcClient.teams.setUserTeam({
                    hackathonId,
                    userId: a.userId,
                    teamId: null,
                }),
                trpcClient.teams.updateProject({
                    projectId: 1,
                    tracks: [],
                    kind: 'software',
                }),
            ];
            for (const call of calls) {
                await expect(call).rejects.toThrowError('UNAUTHORIZED');
            }
        });
    });
});
