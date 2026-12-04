import type { InputFormPageData } from '@/components/application_components/types';
import {
    deriveWaiverStatus,
    getApplicationAge,
    getEffectiveWaiverStatus,
    isUnder19FromApplication,
    needsWaiverAttention,
    parseAgeBandAnswer,
    shouldSyncUnder19Flag,
} from '@/lib/applications/under19';

const ageQuestionPages = [
    {
        title: 'About you',
        questions: [
            {
                type: 'dropdown',
                questionId: 4,
                title: 'Age during the event',
                displayRole: ['table', 'age'],
                choices: [
                    { data: '<=16', name: '<=16' },
                    { data: '17', name: '17' },
                    { data: '18', name: '18' },
                    { data: '19', name: '19' },
                    { data: '24+', name: '24+' },
                ],
            },
        ],
    },
] as unknown as InputFormPageData[];

describe('under-19 waiver helpers', () => {
    describe('parseAgeBandAnswer', () => {
        it('maps under-19 bands to an age below 19', () => {
            assert.equal(parseAgeBandAnswer('<=16'), 16);
            assert.equal(parseAgeBandAnswer('17'), 17);
            assert.equal(parseAgeBandAnswer('18'), 18);
            assert.equal(parseAgeBandAnswer(18), 18);
        });

        it('keeps 19+ bands at or above 19', () => {
            assert.equal(parseAgeBandAnswer('19'), 19);
            assert.equal(parseAgeBandAnswer('24+'), 24);
        });

        it('returns null for missing or unrecognized answers', () => {
            assert.isNull(parseAgeBandAnswer(null));
            assert.isNull(parseAgeBandAnswer(''));
            assert.isNull(parseAgeBandAnswer('N/A'));
            assert.isNull(parseAgeBandAnswer({}));
        });

        it('reads choice objects and arrays', () => {
            assert.equal(parseAgeBandAnswer({ data: '<=16' }), 16);
            assert.equal(parseAgeBandAnswer([{ value: '18' }]), 18);
            assert.equal(parseAgeBandAnswer(['17']), 17);
        });
    });

    it('reads the age from the application response age question', () => {
        assert.equal(getApplicationAge({ '4': '18' }, ageQuestionPages), 18);
        assert.equal(getApplicationAge({ '4': '19' }, ageQuestionPages), 19);
        assert.isNull(getApplicationAge({}, ageQuestionPages));
    });

    it('treats only ages below 19 as under 19', () => {
        assert.isTrue(
            isUnder19FromApplication({ '4': '<=16' }, ageQuestionPages)
        );
        assert.isTrue(
            isUnder19FromApplication({ '4': '18' }, ageQuestionPages)
        );
        assert.isFalse(
            isUnder19FromApplication({ '4': '19' }, ageQuestionPages)
        );
        assert.isFalse(isUnder19FromApplication({}, ageQuestionPages));
    });

    it('defaults the waiver to required for under-19 without wiping verified', () => {
        assert.equal(deriveWaiverStatus(true, 'not_required'), 'required');
        assert.equal(deriveWaiverStatus(true, 'required'), 'required');
        assert.equal(deriveWaiverStatus(true, 'verified'), 'verified');
        assert.equal(deriveWaiverStatus(false, 'required'), 'not_required');
        assert.equal(deriveWaiverStatus(false, 'not_required'), 'not_required');
        assert.equal(deriveWaiverStatus(false, 'verified'), 'verified');
    });

    it('shows a required waiver for a manually flagged under-19', () => {
        assert.equal(
            getEffectiveWaiverStatus(true, 'not_required'),
            'required'
        );
        assert.equal(getEffectiveWaiverStatus(true, 'required'), 'required');
        assert.equal(getEffectiveWaiverStatus(true, 'verified'), 'verified');
        assert.equal(
            getEffectiveWaiverStatus(false, 'not_required'),
            'not_required'
        );
        assert.isTrue(needsWaiverAttention(true, 'not_required'));
        assert.isFalse(needsWaiverAttention(true, 'verified'));
        assert.isFalse(needsWaiverAttention(false, 'required'));
    });

    describe('shouldSyncUnder19Flag', () => {
        it('updates when the stored flag still matches the previous answer', () => {
            assert.isTrue(
                shouldSyncUnder19Flag({
                    previousResponse: { '4': '19' },
                    nextResponse: { '4': '18' },
                    pages: ageQuestionPages,
                    storedHsFlagged: false,
                })
            );
            assert.isFalse(
                shouldSyncUnder19Flag({
                    previousResponse: { '4': '18' },
                    nextResponse: { '4': '19' },
                    pages: ageQuestionPages,
                    storedHsFlagged: true,
                })
            );
        });

        it('preserves an admin override', () => {
            assert.isNull(
                shouldSyncUnder19Flag({
                    previousResponse: { '4': '19' },
                    nextResponse: { '4': '19' },
                    pages: ageQuestionPages,
                    storedHsFlagged: true,
                })
            );
            assert.isNull(
                shouldSyncUnder19Flag({
                    previousResponse: { '4': '18' },
                    nextResponse: { '4': '18' },
                    pages: ageQuestionPages,
                    storedHsFlagged: false,
                })
            );
        });
    });
});
