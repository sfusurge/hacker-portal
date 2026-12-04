import { useId, useState } from 'react';
import { PrimitiveAtom, WritableAtom, useAtom } from 'jotai';
import { QuestionCheckBoxInput } from '../types';
import { CheckBoxWithLabel } from '@/components/ui/checkbox/checkboxWithLabel';
import style from '@/components/ui/checkbox/checkbox.module.css';

export function CheckBoxInput({
    dataAtom,
    disabled = false,
}: {
    dataAtom:
        | PrimitiveAtom<QuestionCheckBoxInput>
        | WritableAtom<
              QuestionCheckBoxInput,
              [val: QuestionCheckBoxInput],
              void
          >;
    disabled?: boolean;
}) {
    const [question, setQuestion] = useAtom(dataAtom);
    const errorId = useId();
    const [showError, setShowError] = useState(false);
    const hasHtml =
        question.label?.includes('<') && question.label?.includes('>');
    const errorMsg = question.errorMsg ?? 'Please agree to continue';
    return (
        <div className={style.errorHolder}>
            <CheckBoxWithLabel
                name={question.label}
                required={(question.required ?? false) && !disabled}
                checked={question.value ?? false}
                disabled={disabled}
                renderHtml={hasHtml}
                aria-describedby={errorId}
                onInvalid={() => setShowError(true)}
                onChange={(e) => {
                    if (e.target.checked) setShowError(false);
                    setQuestion({ ...question, value: e.target.checked });
                }}
            />
            <span id={errorId} className={style.errorText} aria-live="polite">
                {showError ? errorMsg : ''}
            </span>
        </div>
    );
}
