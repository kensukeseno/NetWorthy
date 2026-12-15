import SchemaBuilder from '@pothos/core';
import PrismaPlugin from '@pothos/plugin-prisma';
import type PrismaTypes from '@pothos/plugin-prisma/generated';
import { Decimal } from '@prisma/client/runtime/library';
import { GraphQLError } from 'graphql';
import prisma from '../../lib/prisma';

// Per-request context: the ID of the signed-in user, or null when signed out
export interface GraphQLContext {
  userId: string | null;
}

export const builder = new SchemaBuilder<{
  PrismaTypes: PrismaTypes;
  Context: GraphQLContext;
  // Add Custom types
  Scalars: {
    Decimal: {
      Input: Decimal;
      Output: Decimal;
    };
    DateTime: {
      Input: Date;
      Output: Date;
    };
  };
}>({
  plugins: [PrismaPlugin],
  prisma: {
    client: prisma,
  },
});

// Return the signed-in user's ID, or reject the request when signed out
export function requireUser(ctx: GraphQLContext): string {
  if (!ctx.userId) {
    throw new GraphQLError('You must be signed in.', {
      extensions: { code: 'UNAUTHENTICATED', http: { status: 401 } },
    });
  }
  return ctx.userId;
}
