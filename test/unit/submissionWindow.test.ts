import { canAccessProjectGallery } from '@/lib/submissionWindow';

const now = new Date('2026-06-01T12:00:00Z').getTime();
const pastDate = new Date('2026-05-01T12:00:00Z');
const futureDate = new Date('2026-07-01T12:00:00Z');

describe('canAccessProjectGallery', () => {
    it('closes the gallery when the hackathon has no project gallery date', () => {
        assert.isFalse(canAccessProjectGallery(now, null, pastDate, 'admin'));
        assert.isFalse(canAccessProjectGallery(now, null, pastDate, 'owner'));
        assert.isFalse(canAccessProjectGallery(now, null, pastDate, 'judge'));
        assert.isFalse(canAccessProjectGallery(now, null, pastDate, 'user'));
    });

    it('lets judges and admins browse before the gallery opens', () => {
        assert.isTrue(canAccessProjectGallery(now, futureDate, null, 'admin'));
        assert.isTrue(canAccessProjectGallery(now, futureDate, null, 'owner'));
        assert.isTrue(canAccessProjectGallery(now, futureDate, null, 'judge'));
        assert.isFalse(canAccessProjectGallery(now, futureDate, null, 'user'));
    });

    it('opens the gallery to other users from the gallery date', () => {
        assert.isTrue(canAccessProjectGallery(now, pastDate, null, 'user'));
        assert.isTrue(canAccessProjectGallery(now, pastDate, null, undefined));
    });

    it('uses the gallery date, not the submission deadline', () => {
        assert.isFalse(
            canAccessProjectGallery(now, futureDate, pastDate, 'user')
        );
    });
});
