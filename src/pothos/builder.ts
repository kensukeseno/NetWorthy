import SchemaBuilder from '@pothos/core';
import PrismaPlugin from '@pothos/plugin-prisma';
import type PrismaTypes from '@pothos/plugin-prisma/generated';
import { Decimal } from '@prisma/client/runtime/library';
import prisma from '../../lib/prisma';

export const builder = new SchemaBuilder<{
  PrismaTypes: PrismaTypes;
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
