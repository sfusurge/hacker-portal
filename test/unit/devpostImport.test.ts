import { parseDevpostCsv } from '@/lib/devpost/parseDevpostCsv';

describe('Devpost CSV import parsing', () => {
    it("reads extra member triplets after Devpost's literal ellipsis column", () => {
        const csv = [
            'Project Title,Submission Url,Opt-In Prizes,Submitter First Name,Submitter Last Name,Submitter Email,Additional Team Member Count,Team Member 1 First Name,Team Member 1 Last Name,Team Member 1 Email,...',
            '"Project, One",https://devpost.com/software/project-one,"Best Hardware Project, Best Beginner",Lead,User,lead@example.com,2,Alice,Smith,alice@example.com,Bob,Jones,bob@example.com',
        ].join('\r\n');

        const result = parseDevpostCsv(csv);

        expect(result.issues).toEqual([]);
        expect(result.projects).toHaveLength(1);
        expect(result.projects[0]).toMatchObject({
            sourceRow: 2,
            title: 'Project, One',
            tracks: ['Best Hardware Project', 'Best Beginner'],
            kind: 'hardware',
            memberSeats: [
                { seat: 1, firstName: 'Lead', lastName: 'User' },
                { seat: 2, firstName: 'Alice', lastName: 'Smith' },
                { seat: 3, firstName: 'Bob', lastName: 'Jones' },
            ],
        });
    });

    it('keeps the rest of the importable rows when one project row is invalid', () => {
        const csv = [
            'Project Title,Submission Url,Opt-In Prize,Submitter First Name,Submitter Last Name,Submitter Email,Additional Team Member Count,Team Member 1 First Name,Team Member 1 Last Name,Team Member 1 Email,...',
            'Broken,not-a-url,,Lead,User,lead@example.com,0,,,,',
            'Valid,https://devpost.com/software/valid,,Lead,User,lead@example.com,0,,,,',
        ].join('\n');

        const result = parseDevpostCsv(csv);

        expect(result.projects.map(({ title }) => title)).toEqual(['Valid']);
        expect(result.issues).toMatchObject([
            { sourceRow: 2, code: 'invalid_row' },
        ]);
    });

    it('normalizes URL variants and merges repeated opt-in prizes per project', () => {
        const csv = [
            'Project Title,Submission Url,Opt-In Prize,Submitter First Name,Submitter Last Name,Submitter Email,Additional Team Member Count,Team Member 1 First Name,Team Member 1 Last Name,Team Member 1 Email,...',
            'Project,https://stormhacks2026.devpost.com/software/same?ref=export,Best Software Project,Lead,User,lead@example.com,0,,,,',
            'Project,http://devpost.com/software/same/,Best Hardware Project,Lead,User,lead@example.com,0,,,,',
        ].join('\n');

        const result = parseDevpostCsv(csv);

        expect(result.projects).toHaveLength(1);
        expect(result.projects[0].submissionUrl).toBe(
            'https://devpost.com/software/same'
        );
        expect(result.projects[0].tracks).toEqual([
            'Best Software Project',
            'Best Hardware Project',
        ]);
        expect(result.projects[0].kind).toBe('hardware');
        expect(result.issues).toEqual([]);
    });

    it('defaults to software unless a prize label says hardware', () => {
        const csv = [
            'Project Title,Submission Url,Opt-In Prize,Submitter First Name,Submitter Last Name,Submitter Email,Additional Team Member Count,Team Member 1 First Name,Team Member 1 Last Name,Team Member 1 Email,...',
            'Hardware Project,https://devpost.com/software/hardware-project,Best Hardware Build,Lead,User,lead@example.com,0,,,,',
            'Software Project,https://devpost.com/software/software-project,Best Software Build,Lead,User,lead@example.com,0,,,,',
            'Unknown Project,https://devpost.com/software/unknown-project,Best Demo,Lead,User,lead@example.com,0,,,,',
            'Conflicting Project,https://devpost.com/software/conflicting-project,Best Hardware Software Build,Lead,User,lead@example.com,0,,,,',
        ].join('\n');

        const result = parseDevpostCsv(csv);

        expect(result.projects.map((project) => project.kind)).toEqual([
            'hardware',
            'software',
            'software',
            'hardware',
        ]);
    });

    it('rejects unsupported headers without returning cell contents', () => {
        expect(() =>
            parseDevpostCsv('Project Title,Submission Url\nOne,url')
        ).toThrow('CSV is missing required Devpost project/member columns.');
    });
});
