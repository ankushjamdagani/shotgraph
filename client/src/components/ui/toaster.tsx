import { Toaster as SonnerToaster } from 'sonner';
/** Shared Sonner setup for the application and Storybook. It stands clear of the tools in the page's lower right corner. */
const bottom = 'max(104px, var(--room-toast-bottom, 104px))';

export function Toaster() {
  return <SonnerToaster position="bottom-right" closeButton visibleToasts={3} offset={{ bottom, right: 24 }} mobileOffset={{ bottom, left: 16, right: 16 }} toastOptions={{
    style: {background:'var(--bg-surface)',color:'var(--text-primary)',borderColor:'var(--border-subtle)',borderRadius:'var(--radius-dialog)',boxShadow:'var(--shadow-preview)',fontFamily:'inherit'},
  }}/>;
}
