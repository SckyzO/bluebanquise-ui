import { Spinner } from '@sckyzo/cosmos-react';

/**
 * Says that Log out is under way, over the app, which stays until then. Not a toast: another one
 * would cover it. The region is there before its text, for a screen reader to hear it.
 */
export function LoggingOut({ isUnderWay }: { isUnderWay: boolean }) {
  return (
    <div
      role="status"
      className="pointer-events-none fixed inset-x-0 top-20 z-[10000] flex justify-center"
    >
      {isUnderWay && (
        <div className="flex items-center gap-2.5 rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm font-semibold text-gray-900 shadow-lg dark:border-gray-700 dark:bg-gray-900 dark:text-white">
          <Spinner size="sm" decorative />
          Logging out…
        </div>
      )}
    </div>
  );
}
