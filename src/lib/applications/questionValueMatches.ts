/**
 * Match a stored answer against a visibleWhen/disabledWhen target value.
 * Supports both single-select (`string`) and multi-select (`string[]`) answers,
 * and a single expected value or a list of accepted values.
 */
export function questionValueMatches(
    value: unknown,
    expected: string | string[]
): boolean {
    const expectedValues = Array.isArray(expected) ? expected : [expected];
    if (Array.isArray(value)) {
        return value.some((item) => expectedValues.includes(String(item)));
    }
    return expectedValues.includes(value as string);
}
