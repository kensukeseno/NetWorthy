import { writeFileSync, mkdirSync } from 'fs';
import { printSchema, lexicographicSortSchema } from 'graphql';
import { builder, requireUser } from './builder';
import prisma from '../../lib/prisma';
import bcrypt from 'bcryptjs';
import { GraphQLDecimal } from './decimal';
import { GraphQLDateTime } from 'graphql-scalars';

// Register custom scalars with the builder
builder.addScalarType('Decimal', GraphQLDecimal, {});
builder.addScalarType('DateTime', GraphQLDateTime, {});

// Define custom input types
const UserCreateInput = builder.inputType('UserCreateInput', {
  fields: (t) => ({
    name: t.field({ type: 'String', required: true }),
    email: t.field({ type: 'String', required: true }),
    password: t.field({ type: 'String', required: true }),
  }),
});

// The owner of a new asset or liability is always the signed-in user,
// so the inputs have no userId
const AssetCreateInput = builder.inputType('AssetCreateInput', {
  fields: (t) => ({
    name: t.field({ type: 'String', required: true }),
    typeId: t.field({ type: 'Int', required: true }),
    value: t.field({ type: 'Decimal', required: true }),
    currencyId: t.field({ type: 'Int', required: true }),
  }),
});

const LiabilityCreateInput = builder.inputType('LiabilityCreateInput', {
  fields: (t) => ({
    name: t.field({ type: 'String', required: true }),
    typeId: t.field({ type: 'Int', required: true }),
    value: t.field({ type: 'Decimal', required: true }),
    currencyId: t.field({ type: 'Int', required: true }),
    referenceUrl: t.field({ type: 'String', required: false }),
    monthlyPayment: t.field({ type: 'Decimal', required: false }),
    interestRate: t.field({ type: 'Decimal', required: false }),
  }),
});

// Define Object types
// User has no password field: the hash must never leave the server
builder.prismaObject('User', {
  fields: (t) => ({
    id: t.exposeString('id'),
    name: t.exposeString('name', { nullable: true }),
    email: t.exposeString('email'),
    asset: t.relation('asset'),
    liability: t.relation('liability'),
  }),
});

builder.prismaObject('Asset', {
  fields: (t) => ({
    id: t.exposeString('id'),
    name: t.exposeString('name'),
    value: t.expose('value', { type: 'Decimal' }),
    createdAt: t.expose('createdAt', { type: 'DateTime' }),
    updatedAt: t.expose('updatedAt', { type: 'DateTime' }),
    user: t.relation('user'),
    assetType: t.relation('assetType'),
    currency: t.relation('currency'),
    assetHistory: t.prismaField({
      description: 'Get the most recent asset history from a given date',
      type: ['AssetHistory'],
      args: {
        after: t.arg({ type: 'DateTime' }),
      },
      resolve: async (query, root, args) =>
        prisma.assetHistory.findMany({
          ...query,
          where: {
            assetId: root.id,
            ...(args.after && {
              timestamp: { lte: args.after },
            }),
          },
          orderBy: {
            timestamp: 'desc',
          },
          ...(args.after && { take: 1 }), // Only the latest value on or before "after"
        }),
    }),
  }),
});

builder.prismaObject('AssetHistory', {
  fields: (t) => ({
    id: t.exposeInt('id'),
    value: t.expose('value', { type: 'Decimal' }),
    timestamp: t.expose('timestamp', { type: 'DateTime' }),
    asset: t.relation('asset'),
  }),
});

// Reference data: no links back to assets, which would expose other users' items
builder.prismaObject('AssetType', {
  fields: (t) => ({
    id: t.exposeInt('id'),
    name: t.exposeString('name'),
  }),
});

builder.prismaObject('Currency', {
  fields: (t) => ({
    id: t.exposeInt('id'),
    code: t.exposeString('code'),
    country: t.exposeString('country'),
  }),
});

builder.prismaObject('Liability', {
  fields: (t) => ({
    id: t.exposeString('id'),
    name: t.exposeString('name'),
    value: t.expose('value', { type: 'Decimal' }),
    referenceUrl: t.exposeString('referenceUrl', { nullable: true }),
    monthlyPayment: t.expose('monthlyPayment', {
      type: 'Decimal',
      nullable: true,
    }),
    interestRate: t.expose('interestRate', { type: 'Decimal', nullable: true }),
    createdAt: t.expose('createdAt', { type: 'DateTime' }),
    updatedAt: t.expose('updatedAt', { type: 'DateTime' }),
    user: t.relation('user'),
    liabilityType: t.relation('liabilityType'),
    currency: t.relation('currency'),
    liabilityHistory: t.prismaField({
      description: 'Get the most recent liability history from a given date',
      type: ['LiabilityHistory'],
      args: {
        after: t.arg({ type: 'DateTime' }),
      },
      resolve: async (query, root, args) =>
        prisma.liabilityHistory.findMany({
          ...query,
          where: {
            liabilityId: root.id,
            ...(args.after && {
              timestamp: { lte: args.after },
            }),
          },
          orderBy: {
            timestamp: 'desc',
          },
          ...(args.after && { take: 1 }), // Only the latest value on or before "after"
        }),
    }),
  }),
});

builder.prismaObject('LiabilityType', {
  fields: (t) => ({
    id: t.exposeInt('id'),
    name: t.exposeString('name'),
  }),
});

builder.prismaObject('LiabilityHistory', {
  fields: (t) => ({
    id: t.exposeInt('id'),
    value: t.expose('value', { type: 'Decimal' }),
    timestamp: t.expose('timestamp', { type: 'DateTime' }),
    liability: t.relation('liability'),
  }),
});

// Define Query types. Every query requires a signed-in user.
builder.queryType({
  fields: (t) => ({
    me: t.prismaField({
      description: 'The signed-in user',
      type: 'User',
      resolve: (query, _root, _args, ctx) =>
        prisma.user.findUniqueOrThrow({
          ...query,
          where: { id: requireUser(ctx) },
        }),
    }),
    assets: t.prismaField({
      description: "The signed-in user's assets",
      type: ['Asset'],
      resolve: (query, _root, _args, ctx) =>
        prisma.asset.findMany({
          ...query,
          where: { userId: requireUser(ctx) },
        }),
    }),
    liabilities: t.prismaField({
      description: "The signed-in user's liabilities",
      type: ['Liability'],
      resolve: (query, _root, _args, ctx) =>
        prisma.liability.findMany({
          ...query,
          where: { userId: requireUser(ctx) },
        }),
    }),
    assetTypes: t.prismaField({
      description: 'Get a list of asset types',
      type: ['AssetType'],
      resolve: (query, _root, _args, ctx) => {
        requireUser(ctx);
        return prisma.assetType.findMany({ ...query });
      },
    }),
    liabilityTypes: t.prismaField({
      description: 'Get a list of liability types',
      type: ['LiabilityType'],
      resolve: (query, _root, _args, ctx) => {
        requireUser(ctx);
        return prisma.liabilityType.findMany({ ...query });
      },
    }),
    currencies: t.prismaField({
      description: 'Get a list of currencies',
      type: ['Currency'],
      resolve: (query, _root, _args, ctx) => {
        requireUser(ctx);
        return prisma.currency.findMany({ ...query });
      },
    }),
  }),
});

// Define Mutation types
builder.mutationType({
  fields: (t) => ({
    // The only operation allowed without signing in
    signup: t.prismaField({
      description: 'sign up a new user',
      type: 'User',
      args: {
        data: t.arg({
          type: UserCreateInput,
          required: true,
        }),
      },
      resolve: async (query, _root, args) =>
        prisma.user.create({
          ...query,
          data: {
            name: args.data.name,
            email: args.data.email,
            password: await bcrypt.hash(args.data.password, 10),
          },
        }),
    }),
    addAsset: t.prismaField({
      description: 'create a new asset for the signed-in user',
      type: 'Asset',
      args: {
        data: t.arg({
          type: AssetCreateInput,
          required: true,
        }),
      },
      resolve: async (query, _root, args, ctx) =>
        prisma.asset.create({
          ...query,
          data: {
            userId: requireUser(ctx),
            acquiredAt: new Date(), // replaced by the real date acquired in #57
            name: args.data.name,
            typeId: args.data.typeId,
            value: args.data.value,
            currencyId: args.data.currencyId,
          },
        }),
    }),
    addLiability: t.prismaField({
      description: 'create a new liability for the signed-in user',
      type: 'Liability',
      args: {
        data: t.arg({
          type: LiabilityCreateInput,
          required: true,
        }),
      },
      resolve: async (query, _root, args, ctx) =>
        prisma.liability.create({
          ...query,
          data: {
            userId: requireUser(ctx),
            acquiredAt: new Date(), // replaced by the real date acquired in #57
            name: args.data.name,
            typeId: args.data.typeId,
            value: args.data.value,
            currencyId: args.data.currencyId,
            referenceUrl: args.data.referenceUrl ?? null,
            monthlyPayment: args.data.monthlyPayment ?? null,
            interestRate: args.data.interestRate ?? null,
          },
        }),
    }),
  }),
});

export const schema = builder.toSchema();

// In development, write the schema as SDL to graphql/generated-schema.graphql
// (handy for reading and for editor tooling). Production never writes to disk.
if (process.env.NODE_ENV === 'development') {
  const schemaAsString = printSchema(lexicographicSortSchema(schema));
  mkdirSync('graphql', { recursive: true });
  writeFileSync('graphql/generated-schema.graphql', schemaAsString);
}
