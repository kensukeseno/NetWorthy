import React from 'react';

type SelectFieldProps = React.SelectHTMLAttributes<HTMLSelectElement> &
  React.RefAttributes<HTMLSelectElement> & {
    label?: string;
    placeholder?: string;
    required?: boolean;
  };

const SelectField = React.forwardRef<HTMLSelectElement, SelectFieldProps>(
  ({ label, placeholder, required = false, ...selectProps }, ref) => {
    return (
      <div className="mb-2">
        {label && (
          <label className="block mb-1 font-semibold text-gray-700">
            {label}
            {required && <span className="text-red-500">*</span>}
          </label>
        )}
        <select
          {...selectProps}
          ref={ref}
          defaultValue=""
          className="text-sm w-full border border-gray-300 rounded-md px-4 py-2
                   focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
        >
          <option value="" disabled hidden selected>
            {placeholder}
          </option>
          <option>1</option>
          <option>2</option>
          <option>3</option>
        </select>
      </div>
    );
  },
);

SelectField.displayName = 'SelectField';

export default SelectField;
