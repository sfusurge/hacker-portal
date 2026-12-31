import {
    devpostCsvParseInputSchema,
    devpostImportInputSchema,
} from '@/lib/devpost/importContract';
import { parseDevpostCsv } from '@/lib/devpost/parseDevpostCsv';
import { importDevpostProjects } from '@/server/devpost/importProjects';
import { adminProcedure, router } from '../trpc';

export const devpostProjectsRouter = router({
    parseCsv: adminProcedure
        .input(devpostCsvParseInputSchema)
        .mutation(({ input }) => parseDevpostCsv(input.contents)),

    importProjects: adminProcedure
        .input(devpostImportInputSchema)
        .mutation(async ({ input }) => importDevpostProjects(input)),
});
