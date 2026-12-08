'use client';

import {
    ChangeEvent,
    CSSProperties,
    useEffect,
    useRef,
    useState,
    DragEvent,
} from 'react';
import { DocumentIcon, XMarkIcon } from '@heroicons/react/24/outline';
import {
    CloudArrowUpIcon,
    ExclamationTriangleIcon,
    CheckCircleIcon,
} from '@heroicons/react/24/solid';
import { useAtomValue } from 'jotai';
import { Loader2 } from 'lucide-react';

import { MimeTypes } from '@/components/application_components/types';
import style from './FileUpload.module.css';
import { Button } from '@/components/ui/button';
import { finalErrCheckAtom } from '@/components/application_components/InputForm';
import { cn } from '@/lib/utils';

export interface FileUploadProps {
    id: string;
    accept: string;
    maxSize: number;
    allowMultiple: boolean;
    onFileChange: (files: File[]) => void;
    required?: boolean;
    disabled?: boolean;
    /** Upload immediately when a file is selected. Returns the stored URL. */
    uploadFile?: (
        file: File,
        onProgress: (percentage: number) => void,
        abortSignal?: AbortSignal
    ) => Promise<string>;
    /** URLs that were uploaded previously (for example after a reload). */
    existingFiles?: string[];
    onUploaded?: (url: string) => void;
    onRemoveUploaded?: (url: string) => void;
    /** Keep the stored file URL out of the rendered filename. */
    hideFileUrl?: boolean;
}

interface FileUploadItem {
    filename: string;
    progress: number;
    file: File | undefined;
    size?: number;
    url?: string;
    status: 'selected' | 'uploading' | 'uploaded' | 'error';
}

function filenameFromUrl(url: string) {
    try {
        const pathname = new URL(url, 'http://local').pathname;
        return decodeURIComponent(pathname.split('/').pop() || 'File');
    } catch {
        return decodeURIComponent(
            url.split(/[?#]/)[0].split('/').pop() || 'File'
        );
    }
}

function getFileMetaText(item: FileUploadItem) {
    if (item.size !== undefined) return getFileSize(item.size);
    if (item.status === 'uploaded') return 'PDF document';
    return '';
}

export function FileUpload({
    accept,
    maxSize,
    id,
    allowMultiple,
    onFileChange,
    required = false,
    disabled = false,
    uploadFile,
    existingFiles,
    onUploaded,
    onRemoveUploaded,
    hideFileUrl = false,
}: FileUploadProps) {
    const maxSizeBytes = maxSize * 1024 * 1024;
    const isImmediateUpload = Boolean(uploadFile);
    const ref = useRef<HTMLInputElement>(null);
    const validityRef = useRef<HTMLInputElement>(null);
    const activeUploadsRef = useRef<Set<string>>(new Set());
    const abortControllersRef = useRef<Map<string, AbortController>>(new Map());
    const successTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
        null
    );
    const [errorMsg, setError] = useState<string>('');
    const [uploadedFiles, setUploadedFiles] = useState<
        Record<string, FileUploadItem>
    >(
        () =>
            Object.fromEntries(
                (existingFiles ?? []).map((url) => [
                    url,
                    {
                        filename: filenameFromUrl(url),
                        progress: 100,
                        file: undefined,
                        url,
                        status: 'uploaded' as const,
                    },
                ])
            ) as Record<string, FileUploadItem>
    );

    const [isDragging, setIsDragging] = useState(false);
    const [isFocused, setIsFocused] = useState(false);
    const [isFileFocused, setIsFileFocused] = useState(false);
    const [showUpload, setShowUpload] = useState(true);
    const [showSuccessMessage, setShowSuccessMessage] = useState(
        (existingFiles?.length ?? 0) === 0
    );
    const [isSuccessFading, setIsSuccessFading] = useState(false);

    const clearSuccessTimeout = () => {
        if (successTimeoutRef.current) {
            clearTimeout(successTimeoutRef.current);
            successTimeoutRef.current = null;
        }
    };

    const scheduleSuccessTimeout = () => {
        clearSuccessTimeout();
        successTimeoutRef.current = setTimeout(() => {
            setIsSuccessFading(true);
            successTimeoutRef.current = setTimeout(() => {
                setShowSuccessMessage(false);
                setIsSuccessFading(false);
                successTimeoutRef.current = null;
            }, 150);
        }, 2200);
    };

    useEffect(() => {
        if (!isFocused) return;

        const handleWindowFocus = () => setIsFocused(false);
        window.addEventListener('focus', handleWindowFocus);
        return () => window.removeEventListener('focus', handleWindowFocus);
    }, [isFocused]);

    useEffect(() => {
        const controllers = abortControllersRef.current;
        const activeUploads = activeUploadsRef.current;

        return () => {
            controllers.forEach((controller) => controller.abort());
            controllers.clear();
            activeUploads.clear();
            clearSuccessTimeout();
        };
    }, []);

    // Saved draft can load after mount. Keep stored URLs in sync so a
    // previously uploaded file still shows, and drop files removed elsewhere.
    const uploadedFilesRef = useRef(uploadedFiles);
    uploadedFilesRef.current = uploadedFiles;

    useEffect(() => {
        const stored = existingFiles ?? [];
        if (stored.length === 0) return;
        const storedSet = new Set(stored);

        // Restored files are not a fresh upload; hide the success message.
        if (
            activeUploadsRef.current.size === 0 &&
            Object.keys(uploadedFilesRef.current).length === 0
        ) {
            setShowSuccessMessage(false);
        }

        setUploadedFiles((prev) => {
            let changed = false;
            const next = { ...prev };
            const shownUrls = new Set(
                Object.values(next)
                    .map((item) => item.url)
                    .filter((url): url is string => Boolean(url))
            );

            for (const url of stored) {
                if (shownUrls.has(url)) continue;
                next[url] = {
                    filename: filenameFromUrl(url),
                    progress: 100,
                    file: undefined,
                    url,
                    status: 'uploaded',
                };
                shownUrls.add(url);
                changed = true;
            }

            for (const [key, item] of Object.entries(next)) {
                if (item.url && !storedSet.has(item.url)) {
                    delete next[key];
                    changed = true;
                }
            }

            return changed ? next : prev;
        });
    }, [existingFiles]);

    useEffect(() => {
        if (isImmediateUpload) return;

        onFileChange(
            Object.values(uploadedFiles)
                .map((item) => item.file)
                .filter((item): item is File => item !== undefined)
        );
    }, [uploadedFiles, isImmediateUpload]);

    const validateFileType = (file: File): boolean => {
        if (!accept || accept.trim() === '*' || accept.trim() === '')
            return true;

        const allowedTypes = accept
            .split(',')
            .map((t) => t.trim().toLowerCase());
        const fileName = file.name.toLowerCase();
        const fileType = file.type.toLowerCase();

        return allowedTypes.some((type) => {
            if (type.startsWith('.')) return fileName.endsWith(type);
            if (type.endsWith('/*'))
                return fileType.startsWith(type.replace('/*', ''));
            return fileType === type;
        });
    };

    const cancelUpload = (key: string) => {
        activeUploadsRef.current.delete(key);
        abortControllersRef.current.get(key)?.abort();
        abortControllersRef.current.delete(key);
    };

    const startUpload = async (file: File) => {
        if (!uploadFile) return;

        const controller = new AbortController();
        activeUploadsRef.current.add(file.name);
        abortControllersRef.current.set(file.name, controller);

        try {
            const url = await uploadFile(
                file,
                (percentage) => {
                    setUploadedFiles((prev) => {
                        const item = prev[file.name];
                        if (!item) return prev;

                        return {
                            ...prev,
                            [file.name]: {
                                ...item,
                                progress: Math.min(
                                    100,
                                    Math.max(0, percentage)
                                ),
                            },
                        };
                    });
                },
                controller.signal
            );

            if (abortControllersRef.current.get(file.name) === controller) {
                abortControllersRef.current.delete(file.name);
            }
            if (!activeUploadsRef.current.has(file.name)) return;
            activeUploadsRef.current.delete(file.name);

            setUploadedFiles((prev) => {
                const item = prev[file.name];
                if (!item) return prev;

                return {
                    ...prev,
                    [file.name]: {
                        ...item,
                        file: undefined,
                        url,
                        progress: 100,
                        status: 'uploaded',
                    },
                };
            });
            onUploaded?.(url);
            if (!allowMultiple) {
                setIsSuccessFading(false);
                setShowSuccessMessage(true);
                scheduleSuccessTimeout();
            }
        } catch (error) {
            if (abortControllersRef.current.get(file.name) === controller) {
                abortControllersRef.current.delete(file.name);
            }
            if (!activeUploadsRef.current.has(file.name)) return;
            activeUploadsRef.current.delete(file.name);

            setUploadedFiles((prev) => {
                if (!prev[file.name]) return prev;

                const next = { ...prev };
                delete next[file.name];
                return next;
            });

            const isNetworkError =
                (typeof navigator !== 'undefined' && !navigator.onLine) ||
                error instanceof TypeError;
            setError(
                isNetworkError
                    ? 'Internal error. Please try again.'
                    : 'The file could not be uploaded.'
            );
        }
    };

    const processFiles = (files: FileList | null) => {
        if (!files || files.length === 0) return;
        setIsFocused(false);

        const newUploadedFiles = allowMultiple ? { ...uploadedFiles } : {};
        const filesToUpload: File[] = [];
        let hasError = false;
        let errorText = '';

        for (let i = 0; i < files.length; i++) {
            const f = files.item(i);
            if (f) {
                if (!validateFileType(f)) {
                    hasError = true;
                    errorText =
                        'Unsupported format. Please upload a document in PDF.';
                    continue;
                }

                if (f.size > maxSizeBytes) {
                    hasError = true;
                    errorText = `The file size is too large. Please upload a document smaller than ${maxSize} MB.`;
                    continue;
                }

                const newItem: FileUploadItem = {
                    file: f,
                    filename: f.name,
                    progress: uploadFile ? 0 : 100,
                    size: f.size,
                    status: uploadFile ? 'uploading' : 'selected',
                };

                if (!allowMultiple) {
                    for (const item of Object.values(uploadedFiles)) {
                        if (item.url) onRemoveUploaded?.(item.url);
                    }
                    setUploadedFiles({ [f.name]: newItem });
                    setError('');
                    validityRef.current?.setCustomValidity('');
                    clearSuccessTimeout();
                    setIsSuccessFading(false);
                    setShowSuccessMessage(true);
                    if (uploadFile) {
                        void startUpload(f);
                    } else {
                        scheduleSuccessTimeout();
                    }
                    return;
                } else {
                    newUploadedFiles[f.name] = newItem;
                    if (uploadFile) filesToUpload.push(f);
                }
            }
        }

        if (hasError) {
            setError(errorText);
            validityRef.current?.setCustomValidity(errorText);
        } else {
            setError('');
            validityRef.current?.setCustomValidity('');
        }

        if (allowMultiple) {
            setUploadedFiles(newUploadedFiles);
            for (const file of filesToUpload) {
                void startUpload(file);
            }
        }

        if (ref.current) {
            ref.current.value = '';
        }
    };

    function HandleInputInfoChange(e: ChangeEvent<HTMLInputElement>) {
        processFiles(e.target.files);
    }

    const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        e.stopPropagation();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
        setIsDragging(true);
    };

    const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        e.stopPropagation();
        if (e.currentTarget.contains(e.relatedTarget as Node)) return;
        setIsDragging(false);
    };

    const handleDrop = (e: DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragging(false);
        const files = e.dataTransfer.files;
        if (files && files.length > 0) processFiles(files);
    };

    const finalCheck = useAtomValue(finalErrCheckAtom);
    const [interactivedWith, setInteracted] = useState(false);

    useEffect(() => {
        const items = Object.values(uploadedFiles);
        const count = isImmediateUpload
            ? items.filter((item) => item.status === 'uploaded').length
            : items.filter((item) => item.status !== 'error').length;
        const hasUploading = items.some((item) => item.status === 'uploading');

        if (!finalCheck) {
            if (count > 0) setInteracted(true);
            if (errorMsg && errorMsg !== 'File required') return;
            if (!interactivedWith) {
                validityRef.current?.setCustomValidity('');
                setInteracted(true);
                return;
            }
        }

        if (required && count === 0 && !hasUploading) {
            validityRef.current?.setCustomValidity('no file');
            setError('File required');
            return;
        }

        if (!errorMsg.includes('File type not allowed')) {
            validityRef.current?.setCustomValidity('');
            setError('');
        }
    }, [uploadedFiles, finalCheck, required, isImmediateUpload]);

    const hasFiles = Object.keys(uploadedFiles).length > 0;

    const renderFileRow = (key: string, value: FileUploadItem) => (
        <div className="flex items-center gap-3">
            <div
                className={cn(
                    'flex shrink-0 items-center justify-center rounded-lg bg-neutral-600/30 transition-all duration-150',
                    showSuccessMessage ? 'h-10 w-10' : 'h-8 w-8'
                )}
            >
                {showSuccessMessage && value.status === 'uploading' ? (
                    <Loader2 className="h-5 w-5 animate-spin text-neutral-400" />
                ) : (
                    <DocumentIcon
                        className={cn(
                            'text-neutral-400',
                            showSuccessMessage ? 'h-5 w-5' : 'h-4 w-4'
                        )}
                    />
                )}
            </div>

            <div className="flex flex-1 flex-col gap-1 overflow-hidden text-left">
                {value.url && !hideFileUrl ? (
                    <a
                        href={value.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="truncate hover:underline"
                    >
                        {value.filename}
                    </a>
                ) : (
                    <span className="truncate">{value.filename}</span>
                )}
                <span className="shrink-0 text-xs text-white/60">
                    {getFileMetaText(value)}
                </span>
            </div>

            <button
                type="button"
                onClick={() => {
                    clearSuccessTimeout();
                    setIsSuccessFading(false);
                    cancelUpload(key);
                    setIsFileFocused(false);
                    if (value.url) {
                        onRemoveUploaded?.(value.url);
                    }
                    const newUploadedFiles = { ...uploadedFiles };
                    delete newUploadedFiles[key];
                    setUploadedFiles(newUploadedFiles);
                    setShowUpload(true);
                    setShowSuccessMessage(true);
                    if (ref.current) ref.current.value = '';
                }}
                className="ml-2 shrink-0 text-neutral-600 transition-colors hover:text-neutral-400"
            >
                <XMarkIcon className="h-4 w-4" />
            </button>
        </div>
    );

    return (
        <div
            className={cn(
                style.inputRoot,
                disabled && 'pointer-events-none opacity-50'
            )}
            style={{ '--errorMsg': `"${errorMsg}"` } as CSSProperties}
        >
            <input type="text" ref={validityRef} className="hidden" readOnly />
            <input
                id={`${id}_fileuplad`}
                ref={ref}
                type="file"
                accept={accept}
                onChange={HandleInputInfoChange}
                multiple={allowMultiple}
                disabled={disabled}
                className="hidden"
            />

            <div
                onDragOver={disabled ? undefined : handleDragOver}
                onDragLeave={disabled ? undefined : handleDragLeave}
                onDrop={disabled ? undefined : handleDrop}
                onFocusCapture={() => {
                    if (hasFiles) setIsFileFocused(true);
                }}
                onBlurCapture={(event) => {
                    if (
                        !event.currentTarget.contains(
                            event.relatedTarget as Node
                        )
                    ) {
                        setIsFileFocused(false);
                    }
                }}
                style={{
                    minHeight: hasFiles
                        ? showSuccessMessage
                            ? 170
                            : 48
                        : undefined,
                }}
                className={cn(
                    'flex max-w-[480px] flex-col items-center justify-center overflow-hidden rounded-[8px] border bg-neutral-800/60 text-center transition-all duration-150 ease-out',
                    hasFiles && !showSuccessMessage
                        ? 'gap-2 px-3 py-2'
                        : hasFiles
                          ? 'gap-9 px-3 py-5'
                          : 'gap-4 px-3 py-5',
                    errorMsg
                        ? 'border-danger-400 border-dashed'
                        : isDragging || isFocused || (hasFiles && isFileFocused)
                          ? 'border-brand-500 border-solid'
                          : hasFiles
                            ? 'border-solid border-neutral-600/60'
                            : 'border-dashed border-neutral-600/60'
                )}
            >
                {!hasFiles && showUpload && (
                    <>
                        <CloudArrowUpIcon
                            className={cn(
                                'h-10 w-10 transition-colors',
                                isDragging ? 'text-white' : 'text-neutral-500'
                            )}
                        />

                        <div className="pointer-events-none flex flex-col gap-1">
                            <span className="text-sm text-white">
                                {isDragging
                                    ? 'Drop files here'
                                    : 'Drag and drop a document here'}
                            </span>

                            <span
                                className={cn(
                                    'text-xs font-light',
                                    errorMsg
                                        ? 'text-danger-400'
                                        : 'text-white/60'
                                )}
                            >
                                {errorMsg ? (
                                    'Your file could not be uploaded.'
                                ) : (
                                    <>
                                        {accept
                                            .split(',')
                                            .map((item) => {
                                                const name = getMimeTypeName(
                                                    item.trim()
                                                );
                                                return name === '.pdf'
                                                    ? 'PDF'
                                                    : name;
                                            })
                                            .join(', ')}{' '}
                                        formats up to {maxSize} MB.
                                    </>
                                )}
                            </span>
                        </div>

                        <Button
                            variant={'default'}
                            hierarchy={'secondary'}
                            type="button"
                            className="pointer-events-auto mt-2 h-9 text-xs"
                            onClick={() => {
                                setIsFocused(true);
                                setError('');
                                validityRef.current?.setCustomValidity('');
                                ref.current?.click();
                            }}
                        >
                            Upload Document
                        </Button>
                    </>
                )}

                {hasFiles && showUpload && (
                    <>
                        {Object.entries(uploadedFiles).map(([key, value]) => (
                            <div
                                key={key}
                                className={cn(
                                    'relative flex w-full flex-col',
                                    showSuccessMessage &&
                                        (value.status === 'uploaded'
                                            ? 'gap-4'
                                            : 'gap-2')
                                )}
                            >
                                {renderFileRow(key, value)}

                                {showSuccessMessage &&
                                    value.status === 'uploaded' && (
                                        <div
                                            className={cn(
                                                'text-success-400 flex w-full items-center justify-center gap-2 text-xs transition-opacity duration-150',
                                                isSuccessFading && 'opacity-0'
                                            )}
                                        >
                                            <CheckCircleIcon className="h-4 w-4 shrink-0" />
                                            <span>
                                                Your document was successfully
                                                uploaded.
                                            </span>
                                        </div>
                                    )}
                            </div>
                        ))}

                        {showSuccessMessage && !allowMultiple && (
                            <div
                                className={cn(
                                    'mt-auto transition-opacity duration-150',
                                    isSuccessFading && 'opacity-0'
                                )}
                            >
                                <Button
                                    variant={'default'}
                                    hierarchy={'secondary'}
                                    type="button"
                                    disabled
                                    className="pointer-events-auto h-9 text-xs"
                                >
                                    Upload Document
                                </Button>
                            </div>
                        )}

                        {allowMultiple && (
                            <button
                                type="button"
                                onClick={() => ref.current?.click()}
                                className="mt-1 w-full rounded-md border border-dashed border-neutral-700 py-2 text-xs text-neutral-400 transition-all hover:border-neutral-500 hover:bg-neutral-800/50 hover:text-neutral-300"
                            >
                                + Add another file
                            </button>
                        )}
                    </>
                )}
            </div>

            {errorMsg && (
                <div className="text-danger-400 animate-in fade-in slide-in-from-top-1 mt-2 flex items-center gap-2">
                    <ExclamationTriangleIcon className="h-4 w-4 shrink-0" />
                    <span className="text-xs font-medium">{errorMsg}</span>
                </div>
            )}
        </div>
    );
}

export function getFileSize(n: number) {
    if (n < 1e3) {
        return `${n} B`;
    } else if (n >= 1e3 && n < 1e6) {
        return `${(n / 1e3).toFixed(1)} KB`;
    }
    return `${(n / 1e6).toFixed(1)} MB`;
}

export function getMimeTypeName(mt: MimeTypes | string) {
    const map: Record<MimeTypes, string> = {
        'text/plain': '.txt',
        'application/pdf': '.pdf',
        'image/gif': 'gif',
        'image/jpeg': '.jpeg',
        'image/png': '.png',
        'image/webp': '.webp',
    };
    if (!(mt in map)) return mt;
    return map[mt as MimeTypes];
}
