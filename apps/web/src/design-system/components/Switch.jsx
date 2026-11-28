import { Switch as SwitchBase } from '@base-ui/react/switch';
import './components.css';

export function Switch({ className = '', ...props }) {
  const classes = ['ds-switch', className].filter(Boolean).join(' ');
  return (
    <SwitchBase.Root className={classes} {...props}>
      <SwitchBase.Thumb className="ds-switch-thumb" />
    </SwitchBase.Root>
  );
}
