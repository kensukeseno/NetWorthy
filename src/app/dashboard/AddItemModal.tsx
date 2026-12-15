import { SlideInModal } from '@/reusable/SlideInModal';
import InputField from '@/reusable/InputField';
import SelectField from '@/reusable/SelectField';

interface AddItemModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function AddItemModal({ isOpen, onClose }: AddItemModalProps) {
  return (
    <SlideInModal isOpen={isOpen} onClose={onClose} title="Add New Transaction">
      <div className="flex-1 overflow-y-auto">
        <p>
          with asterisks (<span className="text-red-500">*</span>) to indicate
          required fields
        </p>
        <form className="flex flex-col gap-2 mt-2">
          <label>
            Choose Type
            <span className="text-red-500">*</span>
          </label>
          <div>
            <input
              type="checkbox"
              className="w-3 h-3 bg-gray-100 border-gray-300 rounded focus:ring-blue-500 focus:ring-2"
            />
            Assets
          </div>
          <InputField
            label="Item Name"
            placeholder='e.g., "Amex Credit Card"'
            required={true}
          />
          <SelectField
            label="Category"
            placeholder="Example options below"
            required={true}
          />
          <InputField
            label="Amount"
            placeholder="Enter Amount"
            type="number"
            required={true}
          />
          <SelectField
            label="Currency"
            placeholder="Select Currency"
            required={true}
          />
          <label>
            Date Acquired / Incurred
            <span className="text-red-500">*</span>
          </label>
          <input
            type="date"
            className="w-full border border-gray-300 rounded-md px-4 py-2
                   focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
          />
          <label>Notes</label>
          <textarea className="border-1 border-neutral-300 rounded-xs text-black"></textarea>

          <div className="flex flex-row gap-1 justify-end">
            <button
              className="border-1 border-neutral-300 p-1 w-[20%] rounded-[5px]"
              onClick={onClose}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="text-white bg-indigo-500 w-[20%] rounded-[5px]"
            >
              Submit
            </button>
          </div>
        </form>
      </div>
    </SlideInModal>
  );
}
