import { beforeEach, vi } from 'vitest';
import { getUserData } from '@/server/auth/sessionUser';

vi.mock('@/server/auth/sessionUser', async (importOriginal) => {
    const actual =
        await importOriginal<typeof import('@/server/auth/sessionUser')>();

    return {
        ...actual,
        getUserData: vi.fn(),
    };
});

const TEST_OWNER: Awaited<ReturnType<typeof getUserData>> = {
    id: 0,
    name: null,
    displayId: '000000',
    email: 'test-owner@sfusurge.com',
    emailVerified: true,
    firstName: 'Test',
    lastName: 'Owner',
    userRole: 'owner',
    phoneNumber: null,
    image: null,
    lastSeenAnnouncementsAt: null,
    createdAt: new Date(0),
    updatedAt: new Date(0),
};

// Vitest resets mocks before each test, so seed a caller for admin/owner routes.
beforeEach(() => {
    vi.mocked(getUserData).mockResolvedValue(TEST_OWNER);
});
