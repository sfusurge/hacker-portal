import { parse } from 'csv-parse/sync';
import {
    devpostImportProjectSchema,
    type DevpostImportProject,
} from './importContract';

const MAX_CSV_BYTES = 10 * 1024 * 1024;
const MEMBER_COLUMNS = [
    'Team Member 1 First Name',
    'Team Member 1 Last Name',
    'Team Member 1 Email',
] as const;

export type DevpostCsvRowIssue = {
    sourceRow: number;
    code: 'invalid_row' | 'missing_member_seat_data';
    message: string;
};

export type DevpostCsvParseResult = {
    projects: DevpostImportProject[];
    issues: DevpostCsvRowIssue[];
};

type CsvRecord = string[];

class DevpostCsvRowError extends Error {
    constructor(
        readonly code: DevpostCsvRowIssue['code'],
        message: string
    ) {
        super(message);
    }
}

// finds col by header text, eg. 'Submission Url` will be matched with `Submission URL`
function headerIndex(headers: string[], candidates: string[]): number {
    const normalizedHeaders = new Map(
        headers.map((header, index) => [header.trim().toLowerCase(), index])
    );

    for (const candidate of candidates) {
        const index = normalizedHeaders.get(candidate.toLowerCase());
        if (index !== undefined) return index;
    }

    return -1;
}

function cell(record: CsvRecord, index: number): string | null {
    if (index < 0) return null;
    const value = record[index]?.trim();
    return value ? value : null;
}

function parseNonNegativeInteger(value: string | null): number | null {
    if (value === null || !/^\d+$/.test(value)) return null;
    const parsed = Number(value);
    return Number.isSafeInteger(parsed) ? parsed : null;
}

function kindFromTracks(tracks: string[]): 'software' | 'hardware' {
    const hardwareTrack = tracks.some((track) => /\bhardware\b/i.test(track));
    return hardwareTrack ? 'hardware' : 'software';
}

function parseTracks(value: string | null): string[] {
    if (!value) return [];
    return value
        .split(',')
        .map((track) => track.trim())
        .filter(Boolean);
}

export function normalizeDevpostSubmissionUrl(value: string): string {
    const url = new URL(value.trim());
    const hostname = url.hostname.toLowerCase();
    if (
        (url.protocol !== 'https:' && url.protocol !== 'http:') ||
        (hostname !== 'devpost.com' && !hostname.endsWith('.devpost.com'))
    ) {
        throw new Error('Submission URL must point to devpost.com.');
    }

    url.protocol = 'https:';
    url.hostname = 'devpost.com';
    url.port = '';
    url.search = '';
    url.hash = '';
    url.pathname = url.pathname.replace(/\/+$/, '');
    return url.toString();
}

function rowToProject(
    headers: string[],
    record: CsvRecord,
    sourceRow: number
): DevpostImportProject {
    const titleIndex = headerIndex(headers, ['Project Title']);
    const urlIndex = headerIndex(headers, ['Submission Url', 'Submission URL']);
    const prizeIndex = headerIndex(headers, ['Opt-In Prizes', 'Opt-In Prize']);
    const memberCountIndex = headerIndex(headers, [
        'Additional Team Member Count',
    ]);
    const firstNameIndex = headerIndex(headers, [MEMBER_COLUMNS[0]]);
    const lastNameIndex = headerIndex(headers, [MEMBER_COLUMNS[1]]);
    const emailIndex = headerIndex(headers, [MEMBER_COLUMNS[2]]);
    const submitterFirstNameIndex = headerIndex(headers, [
        'Submitter First Name',
    ]);
    const submitterLastNameIndex = headerIndex(headers, [
        'Submitter Last Name',
    ]);
    const submitterEmailIndex = headerIndex(headers, ['Submitter Email']);
    const teamNameIndex = headerIndex(headers, ['Team Name']);

    const additionalMemberCount = parseNonNegativeInteger(
        cell(record, memberCountIndex)
    );
    if (additionalMemberCount === null) {
        throw new Error('Additional Team Member Count is missing or invalid.');
    }
    if (additionalMemberCount > 24) {
        throw new Error('Project exceeds the supported member-seat limit.');
    }

    const memberSeats = [
        {
            seat: 1,
            firstName: cell(record, submitterFirstNameIndex),
            lastName: cell(record, submitterLastNameIndex),
            email: cell(record, submitterEmailIndex),
        },
    ];

    // Devpost export provides named columns for the first member then puts later
    // members after the "..." header cell without headers
    const memberOneIndexes = [firstNameIndex, lastNameIndex, emailIndex];
    for (
        let memberNumber = 1;
        memberNumber <= additionalMemberCount;
        memberNumber++
    ) {
        const offset = (memberNumber - 1) * 3;
        const indexes =
            memberNumber === 1
                ? memberOneIndexes
                : memberOneIndexes.map((index) => index + offset);
        if (indexes.some((index) => index < 0)) {
            throw new DevpostCsvRowError(
                'missing_member_seat_data',
                `Member ${memberNumber} details are missing from this row.`
            );
        }

        const [firstName, lastName, email] = indexes.map((index) =>
            cell(record, index)
        );
        if (!firstName && !lastName && !email) {
            throw new DevpostCsvRowError(
                'missing_member_seat_data',
                `Member ${memberNumber} details are empty despite the member count.`
            );
        }

        memberSeats.push({
            seat: memberNumber + 1,
            firstName,
            lastName,
            email,
        });
    }

    const tracks = parseTracks(cell(record, prizeIndex));
    const candidate = {
        sourceRow,
        title: cell(record, titleIndex),
        submissionUrl: normalizeDevpostSubmissionUrl(
            cell(record, urlIndex) ?? ''
        ),
        teamName: cell(record, teamNameIndex),
        memberSeats,
        tracks,
        kind: kindFromTracks(tracks),
    };

    return devpostImportProjectSchema.parse(candidate);
}

function sameMemberSeats(
    left: DevpostImportProject['memberSeats'],
    right: DevpostImportProject['memberSeats']
): boolean {
    if (left.length !== right.length) return false;
    return left.every((seat, index) => {
        const other = right[index];
        return (
            seat.seat === other.seat &&
            (seat.firstName ?? '').trim().toLowerCase() ===
                (other.firstName ?? '').trim().toLowerCase() &&
            (seat.lastName ?? '').trim().toLowerCase() ===
                (other.lastName ?? '').trim().toLowerCase() &&
            (seat.email ?? '').trim().toLowerCase() ===
                (other.email ?? '').trim().toLowerCase()
        );
    });
}

function validateHeaders(headers: string[]): void {
    const required = [
        ['Project Title'],
        ['Submission Url', 'Submission URL'],
        ['Submitter First Name'],
        ['Submitter Last Name'],
        ['Submitter Email'],
        ['Additional Team Member Count'],
        [...MEMBER_COLUMNS],
    ];
    const missing = required.filter(
        (aliases) => headerIndex(headers, aliases) < 0
    );

    if (missing.length > 0) {
        throw new Error(
            'CSV is missing required Devpost project/member columns.'
        );
    }
}

export function parseDevpostCsv(contents: string): DevpostCsvParseResult {
    if (Buffer.byteLength(contents, 'utf8') > MAX_CSV_BYTES) {
        throw new Error('CSV exceeds the 10 MB import limit.');
    }

    let records: CsvRecord[];
    try {
        records = parse(contents, {
            bom: true,
            relax_column_count: true,
            skip_empty_lines: true,
            trim: false,
            max_record_size: 1024 * 1024,
        }) as CsvRecord[];
    } catch {
        throw new Error(
            'CSV could not be parsed. Check its quoting and encoding.'
        );
    }

    if (records.length < 2) {
        throw new Error(
            'CSV must include a header and at least one project row.'
        );
    }

    const headers = records[0].map((header) => header.trim());
    validateHeaders(headers);

    const projectsByUrl = new Map<string, DevpostImportProject>();
    const conflictedUrls = new Set<string>();
    const issues: DevpostCsvRowIssue[] = [];

    for (const [index, record] of records.slice(1).entries()) {
        const sourceRow = index + 2;
        try {
            const project = rowToProject(headers, record, sourceRow);
            if (conflictedUrls.has(project.submissionUrl)) {
                issues.push({
                    sourceRow,
                    code: 'invalid_row',
                    message:
                        'This submission URL has conflicting rows in the CSV.',
                });
                continue;
            }

            const existingProject = projectsByUrl.get(project.submissionUrl);
            if (!existingProject) {
                projectsByUrl.set(project.submissionUrl, project);
                continue;
            }

            if (
                existingProject.title !== project.title ||
                existingProject.teamName !== project.teamName ||
                !sameMemberSeats(
                    existingProject.memberSeats,
                    project.memberSeats
                )
            ) {
                projectsByUrl.delete(project.submissionUrl);
                conflictedUrls.add(project.submissionUrl);
                issues.push({
                    sourceRow,
                    code: 'invalid_row',
                    message:
                        'Duplicate submission URL has conflicting project or member data.',
                });
                continue;
            }

            projectsByUrl.set(project.submissionUrl, {
                ...existingProject,
                tracks: [
                    ...new Set([...existingProject.tracks, ...project.tracks]),
                ],
                kind: kindFromTracks([
                    ...existingProject.tracks,
                    ...project.tracks,
                ]),
            });
        } catch (error) {
            issues.push({
                sourceRow,
                code:
                    error instanceof DevpostCsvRowError
                        ? error.code
                        : 'invalid_row',
                message:
                    error instanceof Error
                        ? error.message
                        : 'Project row is invalid.',
            });
        }
    }

    return { projects: [...projectsByUrl.values()], issues };
}
