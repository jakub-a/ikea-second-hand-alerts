import { Toggle } from '@base-ui/react/toggle';
import { ToggleGroup } from '@base-ui/react/toggle-group';
import { Check } from 'lucide-react';
import './components.css';

export function StoreToggleGroup({ stores, value, onValueChange, label = 'Stores' }) {
  const selected = new Set(value);
  return (
    <ToggleGroup
      multiple
      className="store-toggle-group"
      aria-label={label}
      value={value}
      onValueChange={onValueChange}
    >
      {stores.map((store) => (
        <Toggle key={store.id} value={store.id} className="store-toggle">
          {selected.has(store.id) ? (
            <Check className="store-toggle-check" size={16} strokeWidth={2.5} aria-hidden="true" />
          ) : null}
          {store.label}
        </Toggle>
      ))}
    </ToggleGroup>
  );
}
