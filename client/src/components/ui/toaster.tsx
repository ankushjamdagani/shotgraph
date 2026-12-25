import { Toaster as SonnerToaster } from 'sonner';
/** Shared Sonner setup for the application and Storybook. It stands clear of the tools in the page's lower right corner. */
export function Toaster() {
  return <SonnerToaster position="bottom-right" closeButton visibleToasts={3} offset={{ bottom: 104, right: 24 }} mobileOffset={{ bottom: 104, left: 16, right: 16 }} toastOptions={{
    style: {background:'var(--bg-surface)',color:'var(--text-primary)',borderColor:'var(--border-subtle)',borderRadius:'var(--radius-dialog)',boxShadow:'var(--shadow-preview)',fontFamily:'inherit'},
  }}/>;
}
