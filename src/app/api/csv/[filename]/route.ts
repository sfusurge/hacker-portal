import { NextResponse } from 'next/server';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';

type CsvOption = { value: string; name: string };

const CACHE_DURATION = 24 * 60 * 60 * 1000; // 24 hours
const ALLOWED_FILES = ['majors', 'schools', 'countries'] as const;
const FILES_WITH_HEADER = ['majors', 'schools'] as const;

const cache = new Map<
    string,
    { data: CsvOption[]; expires: number; mtimeMs: number }
>();

const ACRONYM_STOP_WORDS = new Set([
    'of',
    'the',
    'and',
    'for',
    'at',
    'in',
    'on',
    'a',
    'an',
    '&',
]);

/** Initials of the meaningful words: University of British Columbia -> UBC. */
function schoolAcronym(name: string): string {
    const words = name
        .replace(/[^A-Za-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter(Boolean);
    const significant = words.filter(
        (word) => !ACRONYM_STOP_WORDS.has(word.toLowerCase())
    );
    return (significant.length > 0 ? significant : words)
        .map((word) => word[0])
        .join('')
        .toUpperCase();
}

function parseCSV(text: string, skipHeader: boolean): CsvOption[] {
    const lines = skipHeader ? text.split('\n').slice(1) : text.split('\n');
    const ans: CsvOption[] = [];
    const seen = new Set<string>();

    for (let line of lines) {
        line = line.replaceAll('"', '').trim();
        if (!line) continue;

        const key = line.toLowerCase();
        if (seen.has(key)) continue;

        seen.add(key);
        ans.push({ value: line, name: line });
    }
    return ans;
}

function compactSearchText(text: string): string {
    return text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

/** Match ignoring spaces and punctuation, so "highschool" finds "High School". */
function matchesQuery(name: string, q: string): boolean {
    const lower = name.toLowerCase();
    if (lower.includes(q)) return true;
    const compactQ = compactSearchText(q);
    if (!compactQ) return false;
    return compactSearchText(lower).includes(compactQ);
}

async function getCsvData(filename: string): Promise<CsvOption[]> {
    if (!ALLOWED_FILES.includes(filename as any)) {
        throw new Error(`File ${filename} is not allowed`);
    }

    const now = Date.now();
    const filePath = path.join(process.cwd(), 'public', `${filename}.csv`);
    const { mtimeMs } = statSync(filePath);
    const cached = cache.get(filename);

    if (cached && now < cached.expires && cached.mtimeMs === mtimeMs) {
        return cached.data;
    }

    const text = readFileSync(filePath, 'utf-8');
    const skipHeader = FILES_WITH_HEADER.includes(filename as any);
    const data = parseCSV(text, skipHeader);

    cache.set(filename, {
        data,
        expires: now + CACHE_DURATION,
        mtimeMs,
    });

    return data;
}

export async function GET(
    req: Request,
    { params }: { params: Promise<{ filename: string }> }
) {
    try {
        const { filename } = await params;

        if (!ALLOWED_FILES.includes(filename as any)) {
            return NextResponse.json(
                { message: `File ${filename} is not allowed` },
                { status: 400 }
            );
        }

        const { searchParams } = new URL(req.url);

        const q = (searchParams.get('query') || '').toLowerCase();

        let limit = Number(searchParams.get('limit')) || 20;
        let offset = Number(searchParams.get('offset')) || 0;

        if (limit < 1) limit = 1;
        if (limit > 200) limit = 200;
        if (offset < 0) offset = 0;

        const data = await getCsvData(filename);

        let filtered = q
            ? data.filter((item) => matchesQuery(item.name, q))
            : data;

        // Queries like UBC, SFU, MIT or CICCC never appear in the school
        // names themselves, so match school initials too. Prefix matches are
        // only useful for short queries; long ones must match exactly.
        if (filename === 'schools' && q.length >= 2) {
            const matchAcronymPrefix = q.length < 5;
            const seen = new Set(
                filtered.map((item) => item.value.toLowerCase())
            );
            const exact: CsvOption[] = [];
            const prefixed: CsvOption[] = [];

            for (const item of data) {
                const key = item.value.toLowerCase();
                if (seen.has(key)) continue;

                const acronym = schoolAcronym(item.name).toLowerCase();
                if (!acronym) continue;

                if (acronym === q) {
                    seen.add(key);
                    exact.push(item);
                } else if (matchAcronymPrefix && acronym.startsWith(q)) {
                    seen.add(key);
                    prefixed.push(item);
                }
            }

            filtered = [...exact, ...filtered, ...prefixed];
        }

        const paged = filtered.slice(offset, offset + limit);

        return NextResponse.json(paged);
    } catch (err) {
        console.error(err);
        return NextResponse.json(
            { message: 'Internal server error' },
            { status: 500 }
        );
    }
}
