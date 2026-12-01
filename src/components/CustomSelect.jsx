import { MintSelect } from '../mint-ui';
import './CustomSelect.css';

/** Thin compatibility wrapper: callers here expect a native-like change event. */
export default function CustomSelect({ options, value, onChange, disabled, className = '' }) {
  return (
    <MintSelect
      className={className}
      options={options}
      value={value}
      onChange={onChange}
      disabled={disabled}
    />
  );
}
