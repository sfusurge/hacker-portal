import { hasDisplayRole } from '@/lib/projects/submissionFormQuestions';
import type { InputFormQuestion, QuestionApiDropdown } from './types';

/**
 * True when a country question is answered with anything other than Canada.
 */
export function showsNonCanadaWarning(question: InputFormQuestion): boolean {
    if (question.type !== 'api-dropdown') return false;

    const apiDropdownQuestion = question as QuestionApiDropdown;
    const title = (apiDropdownQuestion.title ?? '').toLowerCase();
    const apiUrl = (apiDropdownQuestion.apiUrl ?? '').toLowerCase();
    const isCountryQuestion =
        hasDisplayRole(apiDropdownQuestion, 'country') ||
        apiUrl.includes('countr') ||
        title.includes('countr');
    if (!isCountryQuestion) return false;

    const selection =
        typeof apiDropdownQuestion.selection === 'string'
            ? apiDropdownQuestion.selection.trim()
            : '';
    if (selection === '') return false;

    return selection.toLowerCase() !== 'canada';
}
