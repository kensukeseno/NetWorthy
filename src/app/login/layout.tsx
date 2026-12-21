export default function LoginLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <main className="flex flex-row">
      <div className="min-h-screen w-full md:h-screen md:w-1/2 flex flex-col px-4">{children}</div>
      <div className="hidden md:flex h-screen w-1/2 items-center justify-center">
        <img alt=""
          src="/images/dashboard.png"
          className="h-full w-full object-cover"
        />
      </div>
    </main>
  );
}
