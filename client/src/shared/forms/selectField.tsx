import { MultiSelectFilter } from '@/shared/MultiSelectFilter.tsx';
import { useId } from 'react';
import { useFieldContext } from './formContext.tsx';
import { FieldWrapper } from './fieldWrapper.tsx';

interface SelectFieldProps {
  allowEmptyOption?: boolean;
  helperText?: string;
  label: string;
  options: Array<{ label: string; value: string }>;
  placeholder?: string;
  required?: boolean;
  selectClassName?: string;
}

export function SelectField({
  allowEmptyOption,
  helperText,
  label,
  options,
  placeholder,
  required,
  selectClassName,
}: SelectFieldProps) {
  const field = useFieldContext<string>();
  const hasError = field.state.meta.errors.length > 0;
  const selectId = useId();
  const descriptionId = hasError
    ? `${selectId}-error`
    : helperText
      ? `${selectId}-help`
      : undefined;

  return (
    <FieldWrapper
      controlId={selectId}
      helperText={helperText}
      label={label}
      required={required}
    >
      <MultiSelectFilter
        allowClear={false}
        allowFlip={false}
        appearance="select"
        aria-describedby={descriptionId}
        aria-invalid={hasError}
        aria-required={required}
        className={`${selectClassName ?? 'select select-bordered w-full'} ${hasError ? 'select-error' : ''}`}
        id={selectId}
        label={label}
        multiple={false}
        onBlur={field.handleBlur}
        onChange={([value]) => field.handleChange(value)}
        options={
          allowEmptyOption
            ? [
                {
                  label: placeholder ?? `Pick a ${label.toLowerCase()}`,
                  value: '',
                },
                ...options,
              ]
            : options
        }
        placeholder={placeholder ?? `Pick a ${label.toLowerCase()}`}
        searchable={false}
        selected={
          field.state.value ? [field.state.value] : allowEmptyOption ? [''] : []
        }
      />
    </FieldWrapper>
  );
}
