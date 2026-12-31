import {
    matchMemberSeats,
    type CheckedInPortalUser,
} from '@/lib/devpost/matchMemberSeat';
import type { DevpostMemberSeat } from '@/lib/devpost/importContract';

describe('Devpost member matching', () => {
    const seat = (
        firstName: string | null,
        lastName: string | null,
        email: string | null
    ): DevpostMemberSeat => ({ seat: 1, firstName, lastName, email });

    const checkedInUsers: CheckedInPortalUser[] = [
        {
            userId: 10,
            email: 'lead@example.com',
            firstName: 'Alex',
            lastName: 'Rivera',
        },
        {
            userId: 20,
            email: 'other@example.com',
            firstName: 'Sam',
            lastName: 'Chen',
        },
    ];

    it('prefers an exact normalized email match over a name match', () => {
        const [result] = matchMemberSeats(
            [seat('Sam', 'Chen', ' LEAD@example.com ')],
            checkedInUsers
        );

        expect(result).toMatchObject({
            status: 'matched',
            userId: 10,
            method: 'email',
        });
    });

    it('uses a unique normalized full name when email has no checked-in match', () => {
        const [result] = matchMemberSeats(
            [seat('  sam ', ' CHEN ', 'not-an-email')],
            checkedInUsers
        );

        expect(result).toMatchObject({
            status: 'matched',
            userId: 20,
            method: 'unique_name',
        });
    });

    it('returns an exception for ambiguous email instead of guessing by name', () => {
        const [result] = matchMemberSeats(
            [seat('Alex', 'Rivera', 'same@example.com')],
            [
                ...checkedInUsers,
                {
                    userId: 30,
                    email: 'same@example.com',
                    firstName: 'Different',
                    lastName: 'Person',
                },
                {
                    userId: 31,
                    email: 'SAME@example.com',
                    firstName: 'A Different',
                    lastName: 'Person',
                },
            ]
        );

        expect(result).toMatchObject({
            status: 'exception',
            code: 'ambiguous_email',
            candidateUserIds: [30, 31],
        });
    });

    it('returns an exception when a fallback name is not unique', () => {
        const [result] = matchMemberSeats(
            [seat('Sam', 'Chen', null)],
            [
                ...checkedInUsers,
                {
                    userId: 30,
                    email: 'another@example.com',
                    firstName: 'Sam',
                    lastName: 'Chen',
                },
            ]
        );

        expect(result).toMatchObject({
            status: 'exception',
            code: 'ambiguous_name',
            candidateUserIds: [20, 30],
        });
    });

    it('deduplicates repeated check-in rows for the same user', () => {
        const result = matchMemberSeats(
            [seat('Alex', 'Rivera', 'lead@example.com')],
            [...checkedInUsers, checkedInUsers[0]]
        );

        expect(result[0]).toMatchObject({
            status: 'matched',
            userId: 10,
            method: 'email',
        });
    });
});
