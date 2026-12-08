import type { InputFormPageData } from '@/components/application_components/types';
import { createCaller } from '@/server/appRouter';
import {
    TEST_HACKATHON_NAME,
    TEST_HACKATHON_START_DATE,
    TEST_HACKATHON_END_DATE,
    TEST_HACKING_START,
} from '../utils';
import { mockCaller } from '../utils/mocks';

describe('applications routes tests', () => {
    const trpcClient = createCaller({});

    let hackathon: Awaited<
        ReturnType<typeof trpcClient.hackathons.addHackathon>
    >;

    beforeEach(async () => {
        await mockCaller(trpcClient);

        hackathon = await trpcClient.hackathons.addHackathon({
            name: TEST_HACKATHON_NAME,
            startDate: TEST_HACKATHON_START_DATE,
            endDate: TEST_HACKATHON_END_DATE,
            hackingStart: TEST_HACKING_START,
        });
    });

    afterEach(async () => {
        vi.clearAllMocks();
    });

    it('auto-flags under-19 applications from the age answer', async () => {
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
                            { data: '<=16', name: '<=16' },
                            { data: '17', name: '17' },
                            { data: '18', name: '18' },
                            { data: '19', name: '19' },
                        ],
                    },
                ],
            },
        ] as unknown as InputFormPageData[];

        const under19Hackathon = await trpcClient.hackathons.addHackathon({
            name: `${TEST_HACKATHON_NAME} under 19`,
            startDate: TEST_HACKATHON_START_DATE,
            endDate: TEST_HACKATHON_END_DATE,
            hackingStart: TEST_HACKING_START,
            applicationQuestions: ageQuestionPages,
        });

        const adultHackathon = await trpcClient.hackathons.addHackathon({
            name: `${TEST_HACKATHON_NAME} 19+`,
            startDate: TEST_HACKATHON_START_DATE,
            endDate: TEST_HACKATHON_END_DATE,
            hackingStart: TEST_HACKING_START,
            applicationQuestions: ageQuestionPages,
        });

        const under19Application =
            await trpcClient.applications.submitApplication({
                hackathonId: under19Hackathon.id,
                response: { '4': '18' },
            });
        const adultApplication =
            await trpcClient.applications.submitApplication({
                hackathonId: adultHackathon.id,
                response: { '4': '19' },
            });

        assert.isTrue(under19Application.hsFlagged);
        assert.equal(under19Application.waiverStatus, 'required');
        assert.isFalse(adultApplication.hsFlagged);
        assert.equal(adultApplication.waiverStatus, 'not_required');
    });

    it('preserves manual under-19 overrides on response edits', async () => {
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

        const overrideHackathon = await trpcClient.hackathons.addHackathon({
            name: `${TEST_HACKATHON_NAME} override`,
            startDate: TEST_HACKATHON_START_DATE,
            endDate: TEST_HACKATHON_END_DATE,
            hackingStart: TEST_HACKING_START,
            applicationQuestions: ageQuestionPages,
        });

        const application = await trpcClient.applications.submitApplication({
            hackathonId: overrideHackathon.id,
            response: { '4': '18' },
        });

        assert.isTrue(application.hsFlagged);

        // Admin removes the auto flag; an age edit must not put it back.
        await trpcClient.applications.updateApplication({
            hackathonId: overrideHackathon.id,
            userId: application.userId,
            hsFlagged: false,
        });
        const afterRemove = await trpcClient.applications.updateApplication({
            hackathonId: overrideHackathon.id,
            userId: application.userId,
            response: { '4': '19' },
        });
        assert.isFalse(afterRemove.hsFlagged);

        // Admin adds the flag to an adult; an age edit must keep it.
        await trpcClient.applications.updateApplication({
            hackathonId: overrideHackathon.id,
            userId: application.userId,
            hsFlagged: true,
        });
        const afterAdd = await trpcClient.applications.updateApplication({
            hackathonId: overrideHackathon.id,
            userId: application.userId,
            response: { '4': '18' },
        });
        assert.isTrue(afterAdd.hsFlagged);
        assert.equal(afterAdd.waiverStatus, 'required');
    });

    it('when submiting new application, write to database', async () => {
        const response = {
            '1': 'foo bar',
            '2': 'foo@sfusruge.com',
        };

        const application = await trpcClient.applications.submitApplication({
            hackathonId: hackathon.id,
            response,
        });

        assert.isNotNull(application.createdDate);
        assert.equal(application.hackathonId, hackathon.id);
        assert.deepEqual(application.response, response);
    });
});
