/** Opening screen while the app checks the sign-in: the brand, like a phone app's splash screen. */
export function AppSplash() {
  return (
    <div className="flex h-dvh w-screen flex-col items-center justify-center gap-4 bg-[#23408F]" role="status" aria-label="Opening The Dev Scales">
      <span className="flex h-16 w-16 items-center justify-center rounded-[14px] bg-[#fff] text-[30px] font-bold text-[#23408F] shadow-[0_8px_24px_rgba(0,0,0,0.18)]">D</span>
      <span className="text-[17px] font-semibold text-[#fff]">The Dev Scales</span>
      <span className="mt-2 h-[3px] w-24 overflow-hidden rounded-full bg-[#fff]/25">
        <span className="block h-full w-1/3 animate-[splash_1.1s_ease-in-out_infinite] rounded-full bg-[#fff]" />
      </span>
    </div>
  );
}
