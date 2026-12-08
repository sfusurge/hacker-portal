import { PrimitiveAtom, useAtom, useAtomValue, WritableAtom } from 'jotai';
import { QuestionFileUploads } from '../types';
import { FileUpload } from '@/components/ui/FileUpload/FileUpload';
import { hackathonAtom, userInfoAtom } from '@/app/(auth)/ClientContext';
import { submitFile } from '@/lib/blobs';

export function FileUploadInput({
    dataAtom,
    disabled = false,
}: {
    dataAtom:
        | PrimitiveAtom<QuestionFileUploads>
        | WritableAtom<QuestionFileUploads, [val: QuestionFileUploads], void>;
    disabled?: boolean;
}) {
    const [question, setQuestion] = useAtom(dataAtom);
    const hackathon = useAtomValue(hackathonAtom);
    const user = useAtomValue(userInfoAtom);

    const isResume = question.title?.toLowerCase().includes('resume') ?? false;
    const canUploadImmediately = isResume && Boolean(hackathon && user);

    return (
        <FileUpload
            id={question.questionId + ''}
            accept={question.allowedTypes?.join(',') || ''}
            allowMultiple={question.allowMultiple}
            maxSize={question.maxSize}
            onFileChange={(files) => {
                setQuestion({ ...question, fileList: files });
            }}
            required={(question.required ?? false) && !disabled}
            disabled={disabled}
            existingFiles={question.fileLinks}
            hideFileUrl={isResume}
            uploadFile={
                canUploadImmediately
                    ? async (file, onProgress, abortSignal) => {
                          const blob = await submitFile({
                              file,
                              path: `resumes/hackathon-${hackathon!.id}/user-${user!.id}.pdf`,
                              hackathonId: hackathon!.id,
                              userId: user!.id,
                              uploadPath: 'resumes',
                              contentType: 'application/pdf',
                              abortSignal,
                              onUploadProgress: (event) =>
                                  onProgress(event.percentage),
                          });
                          return blob.url;
                      }
                    : undefined
            }
            onUploaded={(url) => {
                setQuestion({
                    ...question,
                    fileLinks: question.allowMultiple
                        ? [...(question.fileLinks ?? []), url]
                        : [url],
                    fileList: [],
                });
            }}
            onRemoveUploaded={(url) => {
                setQuestion({
                    ...question,
                    fileLinks: (question.fileLinks ?? []).filter(
                        (link) => link !== url
                    ),
                    fileList: [],
                });
            }}
        />
    );
}
