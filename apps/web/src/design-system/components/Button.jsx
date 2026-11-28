import './components.css';

export function Button({ variant = 'primary', className = '', type = 'button', ...props }) {
  const classes = ['ds-button', `ds-button-${variant}`, className].filter(Boolean).join(' ');
  return <button type={type} className={classes} {...props} />;
}
