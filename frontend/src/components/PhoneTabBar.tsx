'use client';

import { useEffect, useState } from 'react';
import { BookOpen, LogOut, MoreHorizontal, X, type LucideIcon } from 'lucide-react';
import { DownloadApkButton, InstallAppButton } from './AppInstall';

interface Item<T extends string> {
  tab: T;
  label: string;
  icon: LucideIcon;
}

interface Props<T extends string> {
  main: Item<T>[];
  more: Item<T>[];
  active: T;
  onPick: (tab: T) => void;
  email?: string;
  name?: string;
  onLogout: () => void;
  /** Shown on Find leads while a search runs. */
  searchPercent: number | null;
  /** Small counts on a tab, such as replies waiting. */
  badges?: Partial<Record<T, number>>;
}

/** Bottom tab bar for phones (hidden from md up), with the rest of the pages in a "More" sheet. */
export function PhoneTabBar<T extends string>({ main, more, active, onPick, email, name, onLogout, searchPercent, badges }: Props<T>) {
  const [open, setOpen] = useState(false);
  const moreActive = more.some((item) => item.tab === active);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const pick = (tab: T) => {
    onPick(tab);
    setOpen(false);
    window.scrollTo({ top: 0 });
  };

  const tabClass = (on: boolean) =>
    `relative flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 pb-1.5 pt-2 text-[11px] leading-tight ${on ? 'font-semibold text-[#1B3272]' : 'text-[#5E6573]'}`;

  return (
    <>
      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-40 flex border-t border-[#DDE0E6] bg-[#fff] pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        {main.map((item) => {
          const on = item.tab === active && !open;
          const Icon = item.icon;
          return (
            <button key={item.tab} type="button" onClick={() => pick(item.tab)} aria-current={on ? 'page' : undefined} className={tabClass(on)}>
              <span className={`flex h-7 w-12 items-center justify-center rounded-full ${on ? 'bg-[#E8EDF8]' : ''}`}>
                <Icon className="h-[19px] w-[19px]" strokeWidth={on ? 2.2 : 1.8} />
              </span>
              <span className="max-w-full truncate px-0.5">{item.label}</span>
              {!!badges?.[item.tab] && (
                <span className="absolute right-[22%] top-1 min-w-[16px] rounded-full bg-[#B42330] px-1 text-center text-[10px] font-bold leading-4 text-[#fff]">{badges[item.tab]}</span>
              )}
              {searchPercent !== null && item.tab === main[0]?.tab && (
                <span className="absolute right-[18%] top-1 rounded-full bg-[#23408F] px-1 text-[9px] font-bold text-[#fff]">{searchPercent}%</span>
              )}
            </button>
          );
        })}
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-haspopup="dialog" className={tabClass(open || moreActive)}>
          <span className={`flex h-7 w-12 items-center justify-center rounded-full ${open || moreActive ? 'bg-[#E8EDF8]' : ''}`}>
            <MoreHorizontal className="h-[19px] w-[19px]" />
          </span>
          More
        </button>
      </nav>

      {open && (
        <div className="fixed inset-0 z-30 md:hidden" role="dialog" aria-modal="true" aria-label="More pages">
          <button type="button" aria-label="Close" className="absolute inset-0 bg-[#1B1F27]/40" onClick={() => setOpen(false)} />
          <div className="absolute inset-x-0 bottom-0 rounded-t-[14px] bg-[#fff] px-3 pb-[calc(4.5rem+env(safe-area-inset-bottom))] pt-3 shadow-[0_-8px_24px_rgba(27,31,39,0.12)]">
            <div className="flex items-center justify-between px-2 pb-2">
              <div className="min-w-0">
                <div className="truncate text-[14px] font-semibold">{name}</div>
                <div className="truncate text-[12px] text-[#5E6573]">{email}</div>
              </div>
              <button type="button" onClick={() => setOpen(false)} className="rounded-[5px] p-2 text-[#5E6573]" aria-label="Close">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="border-t border-[#EDEFF2] pt-1">
              {more.map((item) => {
                const Icon = item.icon;
                const on = item.tab === active;
                return (
                  <button
                    key={item.tab}
                    type="button"
                    onClick={() => pick(item.tab)}
                    className={`flex w-full items-center gap-3 rounded-[6px] px-3 py-3 text-left text-[15px] ${on ? 'bg-[#E8EDF8] font-semibold text-[#1B3272]' : 'text-[#1B1F27]'}`}
                  >
                    <Icon className="h-5 w-5 text-[#5E6573]" strokeWidth={1.8} /> {item.label}
                  </button>
                );
              })}
              <a href="/handbook" className="flex w-full items-center gap-3 rounded-[6px] px-3 py-3 text-[15px] text-[#1B1F27]">
                <BookOpen className="h-5 w-5 text-[#5E6573]" strokeWidth={1.8} /> Handbook
              </a>
            </div>
            <div className="mt-1 flex items-center justify-between border-t border-[#EDEFF2] px-3 pt-3">
              <button type="button" onClick={onLogout} className="inline-flex items-center gap-2 py-1 text-[14px] text-[#871A22]">
                <LogOut className="h-4 w-4" /> Sign out
              </button>
              <span className="flex items-center gap-4">
                <InstallAppButton />
                <DownloadApkButton />
              </span>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
