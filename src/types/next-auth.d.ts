import type { DefaultSession } from 'next-auth';

// Add the user's database ID to the session and the JWT
declare module 'next-auth' {
  interface Session {
    user?: DefaultSession['user'] & {
      id: string;
    };
  }
}

declare module 'next-auth/jwt' {
  interface JWT {
    id?: string;
  }
}
