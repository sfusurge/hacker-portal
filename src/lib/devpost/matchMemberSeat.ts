import type {
    DevpostMemberSeat,
    DevpostSeatMatchResult,
} from './importContract';

export type CheckedInPortalUser = {
    userId: number;
    email: string;
    firstName: string | null;
    lastName: string | null;
};

function normalizeEmail(value: string): string {
    return value.trim().toLowerCase();
}

function normalizeName(value: string | null): string {
    return (value ?? '')
        .normalize('NFC')
        .trim()
        .replace(/\s+/g, ' ')
        .toLowerCase();
}

function nameKey(
    firstName: string | null,
    lastName: string | null
): string | null {
    const first = normalizeName(firstName);
    const last = normalizeName(lastName);
    return first && last ? `${first}\u0000${last}` : null;
}

function isEmail(value: string): boolean {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function add(index: Map<string, Set<number>>, key: string, userId: number) {
    const ids = index.get(key) ?? new Set<number>();
    ids.add(userId);
    index.set(key, ids);
}

function seatResult(
    seat: DevpostMemberSeat,
    userId: number,
    method: 'email' | 'unique_name'
): DevpostSeatMatchResult {
    return { status: 'matched', seat, userId, method };
}

function exception(
    seat: DevpostMemberSeat,
    code: 'no_match' | 'ambiguous_email' | 'ambiguous_name',
    candidateUserIds: number[] = []
): DevpostSeatMatchResult {
    return {
        status: 'exception',
        seat,
        code,
        candidateUserIds: candidateUserIds.sort((a, b) => a - b),
    };
}

export function matchMemberSeats(
    seats: DevpostMemberSeat[],
    checkedInUsers: CheckedInPortalUser[]
): DevpostSeatMatchResult[] {
    const usersByEmail = new Map<string, Set<number>>();
    const usersByName = new Map<string, Set<number>>();

    for (const user of checkedInUsers) {
        const email = normalizeEmail(user.email);
        if (isEmail(email)) add(usersByEmail, email, user.userId);

        const name = nameKey(user.firstName, user.lastName);
        if (name) add(usersByName, name, user.userId);
    }

    return seats.map((seat) => {
        if (seat.email) {
            const email = normalizeEmail(seat.email);
            const ids = isEmail(email)
                ? [...(usersByEmail.get(email) ?? [])]
                : [];
            if (ids.length === 1) return seatResult(seat, ids[0], 'email');
            if (ids.length > 1) return exception(seat, 'ambiguous_email', ids);
        }

        const name = nameKey(seat.firstName, seat.lastName);
        const ids = name ? [...(usersByName.get(name) ?? [])] : [];
        if (ids.length === 1) return seatResult(seat, ids[0], 'unique_name');
        if (ids.length > 1) return exception(seat, 'ambiguous_name', ids);
        return exception(seat, 'no_match');
    });
}
