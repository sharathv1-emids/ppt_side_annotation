import { ReactNode } from 'react';
import { AlertCircle, CheckCircle } from 'lucide-react';

export const Alert = ({
  type,
  title,
  message,
  onClose
}: {
  type: 'error' | 'success';
  title: string;
  message: string;
  onClose: () => void;
}) => {
  const bgColor = type === 'error' ? 'bg-red-50 border-red-200' : 'bg-green-50 border-green-200';
  const textColor = type === 'error' ? 'text-red-800' : 'text-green-800';
  const Icon = type === 'error' ? AlertCircle : CheckCircle;

  return (
    <div className={`border ${bgColor} rounded-md p-4 mb-4 flex items-start gap-3`}>
      <Icon className={`w-5 h-5 ${textColor} flex-shrink-0 mt-0.5`} />
      <div className="flex-1">
        <h3 className={`font-semibold ${textColor}`}>{title}</h3>
        <p className={`text-sm mt-1 ${textColor} opacity-90`}>{message}</p>
      </div>
      <button
        onClick={onClose}
        className={`text-sm font-medium ${textColor} hover:opacity-70`}
      >
        Dismiss
      </button>
    </div>
  );
};

export const Button = ({
  children,
  onClick,
  disabled = false,
  variant = 'primary',
  size = 'md',
  className = '',
  title,
  type = 'button'
}: {
  children: ReactNode;
  onClick?: () => void | Promise<void>;
  disabled?: boolean;
  variant?: 'primary' | 'secondary' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  title?: string;
  type?: 'button' | 'submit' | 'reset';
}) => {
  const baseClasses =
    'font-medium rounded-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed';

  const variantClasses = {
    primary: 'bg-blue-600 text-white hover:bg-blue-700',
    secondary: 'bg-gray-200 text-gray-900 hover:bg-gray-300',
    danger: 'bg-red-600 text-white hover:bg-red-700'
  };

  const sizeClasses = {
    sm: 'px-3 py-1 text-sm',
    md: 'px-4 py-2 text-base',
    lg: 'px-6 py-3 text-lg'
  };

  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={`${baseClasses} ${variantClasses[variant]} ${sizeClasses[size]} ${className}`}
    >
      {children}
    </button>
  );
};

export const Card = ({
  children,
  className = ''
}: {
  children: ReactNode;
  className?: string;
}) => (
  <div className={`bg-white rounded-lg shadow-md border border-gray-200 ${className}`}>
    {children}
  </div>
);
