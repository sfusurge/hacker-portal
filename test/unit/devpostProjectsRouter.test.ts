import { createCaller } from '@/server/appRouter';
import { databaseClient } from '@/db/client';
import { checkIns } from '@/db/schema/checkIn';
import { devpostProjects } from '@/db/schema/devpostProjects';
import { events } from '@/db/schema/events';
import { members } from '@/db/schema/members';
import { teams } from '@/db/schema/teams';
import { eq } from 'drizzle-orm';
import { mockCaller } from '../utils/mocks';
import {
    TEST_HACKATHON_END_DATE,
    TEST_HACKATHON_NAME,
    TEST_HACKATHON_START_DATE,
    TEST_HACKING_START,
} from '../utils';

describe('Devpost match preview', () => {
    const trpcClient = createCaller({});

    it('accepts CSV and returns parsed projects and row issues', async () => {
        const parsed = await trpcClient.devpostProjects.parseCsv({
            contents: [
                'Project Title,Submission Url,Opt-In Prize,Submitter First Name,Submitter Last Name,Submitter Email,Additional Team Member Count,Team Member 1 First Name,Team Member 1 Last Name,Team Member 1 Email,...',
                'CSV Project,https://devpost.com/software/csv-project,"Best Hardware, Best Beginner",First,Person,first@surge.test,0,,,,',
            ].join('\n'),
        });

        expect(parsed.projects).toHaveLength(1);
        expect(parsed.projects[0]).toMatchObject({
            title: 'CSV Project',
            tracks: ['Best Hardware', 'Best Beginner'],
            kind: 'hardware',
        });
        expect(parsed.issues).toEqual([]);
        expect(await databaseClient.select().from(devpostProjects)).toEqual([]);
    });

    async function createCheckInEvent() {
        const firstUser = await mockCaller(trpcClient, {
            email: 'first@surge.test',
            firstName: 'First',
            lastName: 'Person',
        });
        const secondUser = await mockCaller(trpcClient, {
            email: 'second@surge.test',
            firstName: 'Second',
            lastName: 'Person',
        });
        const hackathon = await trpcClient.hackathons.addHackathon({
            name: TEST_HACKATHON_NAME,
            startDate: TEST_HACKATHON_START_DATE,
            endDate: TEST_HACKATHON_END_DATE,
            hackingStart: TEST_HACKING_START,
        });
        const [event] = await databaseClient
            .insert(events)
            .values({
                hackathonId: hackathon.id,
                title: 'Check-in',
                color: '#000000',
                startDate: new Date(),
                endDate: new Date(),
                location: 'here',
                hasCheckIn: true,
            })
            .returning();

        await databaseClient.insert(checkIns).values([
            { eventId: event.id, userId: firstUser!.id },
            { eventId: event.id, userId: secondUser!.id },
        ]);

        return {
            firstUser: firstUser!,
            secondUser: secondUser!,
            hackathon,
            event,
        };
    }

    it('rejects a check-in event from a different hackathon', async () => {
        const { event } = await createCheckInEvent();
        const otherHackathon = await trpcClient.hackathons.addHackathon({
            name: 'Different hackathon',
            startDate: TEST_HACKATHON_START_DATE,
            endDate: TEST_HACKATHON_END_DATE,
            hackingStart: TEST_HACKING_START,
        });

        await expect(
            trpcClient.devpostProjects.importProjects({
                hackathonId: otherHackathon.id,
                checkInEventId: event.id,
                projects: [
                    {
                        sourceRow: 2,
                        title: 'Preview Project',
                        submissionUrl:
                            'https://devpost.com/software/preview-project',
                        teamName: null,
                        tracks: [],
                        kind: 'software',
                        memberSeats: [
                            {
                                seat: 1,
                                firstName: 'First',
                                lastName: 'Person',
                                email: 'first@surge.test',
                            },
                        ],
                    },
                ],
            })
        ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    });

    it('imports and links a project idempotently on rerun', async () => {
        const { firstUser, secondUser, hackathon, event } =
            await createCheckInEvent();
        const input = {
            hackathonId: hackathon.id,
            checkInEventId: event.id,
            projects: [
                {
                    sourceRow: 2,
                    title: 'Imported Project',
                    submissionUrl:
                        'https://devpost.com/software/imported-project',
                    teamName: null,
                    tracks: ['Best Hardware', 'Best Beginner'],
                    kind: 'hardware' as const,
                    memberSeats: [
                        {
                            seat: 1,
                            firstName: 'First',
                            lastName: 'Person',
                            email: 'first@surge.test',
                        },
                        {
                            seat: 2,
                            firstName: 'Second',
                            lastName: 'Person',
                            email: 'second@surge.test',
                        },
                    ],
                },
            ],
        };

        const firstImport =
            await trpcClient.devpostProjects.importProjects(input);
        expect(firstImport.summary).toMatchObject({
            created: 1,
            updated: 0,
            unchanged: 0,
            needsReview: 0,
            failed: 0,
        });
        expect(firstImport.projects[0]).toMatchObject({
            status: 'imported',
            action: 'created',
            teamResolution: 'created_team',
            teamName: 'Imported Project',
        });

        const secondImport =
            await trpcClient.devpostProjects.importProjects(input);
        expect(secondImport.summary.unchanged).toBe(1);
        expect(
            await databaseClient.select().from(devpostProjects)
        ).toHaveLength(1);
        expect(await databaseClient.select().from(teams)).toHaveLength(1);
        expect(await databaseClient.select().from(members)).toHaveLength(2);
        expect(secondImport.projects[0].teamId).toBe(
            firstImport.projects[0].teamId
        );

        await databaseClient
            .delete(members)
            .where(eq(members.userId, secondUser.id));
        const restoredImport =
            await trpcClient.devpostProjects.importProjects(input);
        expect(restoredImport.summary.updated).toBe(1);
        expect(await databaseClient.select().from(members)).toHaveLength(2);
    });

    it('imports a matched project while keeping unmatched seats reviewable', async () => {
        const { firstUser, hackathon, event } = await createCheckInEvent();
        const result = await trpcClient.devpostProjects.importProjects({
            hackathonId: hackathon.id,
            checkInEventId: event.id,
            projects: [
                {
                    sourceRow: 2,
                    title: 'Partial Match',
                    submissionUrl: 'https://devpost.com/software/partial-match',
                    teamName: null,
                    tracks: [],
                    kind: 'software',
                    memberSeats: [
                        {
                            seat: 1,
                            firstName: 'First',
                            lastName: 'Person',
                            email: 'first@surge.test',
                        },
                        {
                            seat: 2,
                            firstName: 'Unknown',
                            lastName: 'Person',
                            email: 'unknown@surge.test',
                        },
                    ],
                },
            ],
        });

        expect(result.summary).toMatchObject({ created: 1, needsReview: 1 });
        expect(result.projects[0].status).toBe('needs_review');
        expect(result.projects[0].action).toBe('created');
        expect(result.projects[0].seatResults[0]).toMatchObject({
            status: 'matched',
            userId: firstUser.id,
        });
        expect(result.projects[0].seatResults[1]).toMatchObject({
            status: 'exception',
            code: 'no_match',
        });
        expect(
            await databaseClient.select().from(devpostProjects)
        ).toHaveLength(1);
        expect(await databaseClient.select().from(teams)).toHaveLength(1);
    });
});
