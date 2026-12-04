import type { InputFormPageData } from '@/components/application_components/types';
import { databaseClient } from '@/db/client';
import { applications } from '@/db/schema/applications';
import { checkIns } from '@/db/schema/checkIn';
import { events } from '@/db/schema/events';
import { getUserData } from '@/server/auth/sessionUser';
import { createCaller } from '@/server/appRouter';
import { eq } from 'drizzle-orm';
import { mockCaller } from '../utils/mocks';
import {
    TEST_HACKATHON_END_DATE,
    TEST_HACKATHON_NAME,
    TEST_HACKATHON_START_DATE,
    TEST_HACKING_START,
} from '../utils';

describe('check-in waiver gate', () => {
    const trpcClient = createCaller({});

    const ageQuestionPages = [
        {
            title: 'About you',
            questions: [
                {
                    type: 'dropdown',
                    questionId: 4,
                    title: 'Age during the event',
                    displayRole: ['table', 'age'],
                    required: true,
                    choices: [
                        { data: '18', name: '18' },
                        { data: '19', name: '19' },
                    ],
                },
            ],
        },
    ] as unknown as InputFormPageData[];

    async function acceptedUnder19Application() {
        const user = await mockCaller(trpcClient);
        const hackathon = await trpcClient.hackathons.addHackathon({
            name: TEST_HACKATHON_NAME,
            startDate: TEST_HACKATHON_START_DATE,
            endDate: TEST_HACKATHON_END_DATE,
            hackingStart: TEST_HACKING_START,
            applicationQuestions: ageQuestionPages,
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

        const application = await trpcClient.applications.submitApplication({
            hackathonId: hackathon.id,
            response: { '4': '18' },
        });
        await trpcClient.applications.updateApplication({
            hackathonId: hackathon.id,
            userId: application.userId,
            status: 'Accepted',
        });

        return { user, hackathon, event, application };
    }

    it('blocks an unverified under-19 check-in and inserts nothing', async () => {
        const { event, application } = await acceptedUnder19Application();

        await expect(
            trpcClient.checkIn.checkIn({
                userId: application.userId,
                eventId: event.id,
            })
        ).rejects.toMatchObject({
            code: 'PRECONDITION_FAILED',
            message: 'WAIVER_REQUIRED',
        });

        const rows = await databaseClient.select().from(checkIns);
        assert.isEmpty(rows);

        const state = await trpcClient.checkIn.getWaiverState({
            hackathonId: event.hackathonId,
            userId: application.userId,
        });
        assert.isTrue(state.under19);
        assert.equal(state.waiverStatus, 'required');
    });

    it('does not let a hacker verify their own waiver', async () => {
        const { user, hackathon } = await acceptedUnder19Application();
        const owner = await getUserData();
        if (!owner) throw new Error('missing mocked owner');

        vi.mocked(getUserData).mockResolvedValue({
            ...owner,
            id: user!.id,
            userRole: 'user',
        });

        await expect(
            trpcClient.applications.updateApplication({
                hackathonId: hackathon.id,
                userId: user!.id,
                waiverStatus: 'verified',
            })
        ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    });

    it('verifies the waiver and checks in when it is presented', async () => {
        const { event, application } = await acceptedUnder19Application();

        const checkedIn = await trpcClient.checkIn.checkIn({
            userId: application.userId,
            eventId: event.id,
            waiverAcknowledged: true,
        });

        assert.isTrue(checkedIn);

        const rows = await databaseClient.select().from(checkIns);
        assert.lengthOf(rows, 1);
        assert.equal(rows[0].userId, application.userId);
        assert.equal(rows[0].eventId, event.id);

        const [stored] = await databaseClient
            .select({ waiverStatus: applications.waiverStatus })
            .from(applications)
            .where(eq(applications.userId, application.userId));
        assert.equal(stored.waiverStatus, 'verified');

        const state = await trpcClient.checkIn.getWaiverState({
            hackathonId: event.hackathonId,
            userId: application.userId,
        });
        assert.equal(state.waiverStatus, 'verified');
    });
});
