import type { NextAuthOptions } from 'next-auth';
import GoogleProvider from 'next-auth/providers/google';
import CredentialsProvider from 'next-auth/providers/credentials';
import { PrismaAdapter } from '@auth/prisma-adapter';
import bcrypt from 'bcryptjs';
import prisma from './prisma';
import { isEmailAllowed } from './allowlist';

// NextAuth settings, shared by the auth route and anything that needs the signed-in user
export const authOptions: NextAuthOptions = {
  adapter: PrismaAdapter(prisma),
  providers: [
    GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID!,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
    }),
    CredentialsProvider({
      credentials: {
        email: {
          label: 'Email',
          type: 'email',
        },
        password: { label: 'Password', type: 'password' },
      },
      async authorize(credentials) {
        if (!credentials) {
          return null;
        }

        try {
          const user = await prisma.user.findUnique({
            where: {
              email: credentials.email,
            },
          });

          if (!user || !user.password) {
            return null;
          }

          const isValidPassword = await bcrypt.compare(
            credentials.password,
            user.password,
          );

          if (!isValidPassword) {
            return null;
          }

          // Any object returned will be saved in `user` property of the JWT
          return {
            id: user.id,
            name: user.name,
            email: user.email,
          };
        } catch (error) {
          console.error('Error during authentication:', error);
          return null;
        }
      },
    }),
  ],
  pages: {
    signIn: '/login',
  },
  session: {
    strategy: 'jwt',
    maxAge: 15 * 60, // token is valid for 15 minutes
  },
  secret: process.env.NEXTAUTH_SECRET,
  callbacks: {
    // Runs for every sign-in, by password or Google, before an account is created.
    // Someone removed from the allowlist can no longer sign in either.
    async signIn({ user }) {
      return isEmailAllowed(user.email);
    },
    // Control token valid period
    async jwt({ token, user, account }) {
      const now = Math.floor(Date.now() / 1000); // current time in seconds

      // First time: when user logs in
      if (user) {
        token.id = user.id;
        token.email = user.email;
        token.name = user.name;
        token.iat = now; // record issue time
      }

      // If signed in with Google, store OAuth tokens
      if (account?.provider === 'google') {
        token.accessToken = account.access_token;
        token.refreshToken = account.refresh_token;
        token.accessTokenExpires = account.expires_in; // epoch seconds
      }

      // If signed in via Google and token is expired, refresh it
      if (
        token.accessTokenExpires &&
        now >= (token.accessTokenExpires as number) &&
        token.refreshToken
      ) {
        try {
          const refreshed = await refreshGoogleAccessToken(
            token.refreshToken as string,
          );
          token.accessToken = refreshed.access_token;
          token.accessTokenExpires = now + refreshed.expires_in;
          token.refreshToken = refreshed.refresh_token ?? token.refreshToken;
        } catch (err) {
          console.error('Failed to refresh access token:', err);
          token.error = 'RefreshAccessTokenError';
        }
      }

      const refreshInterval = 5 * 60; // 5 mins

      // Reissue the token if it's older than refreshInterval (Credentials login)
      if (token.iat && now - Number(token.iat) > refreshInterval) {
        token.iat = now;
      }

      return token;
    },
    async session({ session, token }) {
      // You control what session() returns to the client here
      if (session.user) {
        session.user.id = token.id as string;
        session.user.email = token.email as string;
        session.user.name = token.name as string;
      }

      return session;
    },
  },
};

async function refreshGoogleAccessToken(refreshToken: string) {
  const url =
    'https://oauth2.googleapis.com/token?' +
    new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID!,
      client_secret: process.env.GOOGLE_CLIENT_SECRET!,
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    });

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  });

  const data = await res.json();

  if (!res.ok) {
    throw new Error(data.error || 'Failed to refresh token');
  }

  return data;
}
