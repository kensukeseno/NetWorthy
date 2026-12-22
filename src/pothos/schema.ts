import { writeFileSync, mkdirSync } from 'fs';
import { printSchema, lexicographicSortSchema } from 'graphql';
import { builder, requireUser } from './builder';
import prisma from '../../lib/prisma';
import bcrypt from 'bcryptjs';
import { GraphQLDecimal } from './decimal';
import { GraphQLDateTime } from 'graphql-scalars';
import {
  createAsset,
  createLiability,
  notFound,
  userError,
  updateAsset,
  updateAssetBalance,
  updateLiability,
  updateLiabilityBalance,
} from '../../lib/items';
import { itemHistory, type ItemHistoryResult, type ItemPoint } from '../../lib/itemHistory';
import { isEmailAllowed, NOT_ALLOWED_MESSAGE } from '../../lib/allowlist';
import {
  history,
  summary,
  type HistoryPoint,
  type HistoryResult,
} from '../../lib/history';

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
// so the inputs have no userId.
// "acquiredAt" is the date acquired (or incurred), as midnight UTC of that day.
const AssetCreateInput = builder.inputType('AssetCreateInput', {
  fields: (t) => ({
    name: t.field({ type: 'String', required: true }),
    typeId: t.field({ type: 'Int', required: true }),
    value: t.field({ type: 'Decimal', required: true }),
    currencyId: t.field({ type: 'Int', required: true }),
    acquiredAt: t.field({ type: 'DateTime', required: true }),
    notes: t.field({ type: 'String', required: false }),
  }),
});

const LiabilityCreateInput = builder.inputType('LiabilityCreateInput', {
  fields: (t) => ({
    name: t.field({ type: 'String', required: true }),
    typeId: t.field({ type: 'Int', required: true }),
    value: t.field({ type: 'Decimal', required: true }),
    currencyId: t.field({ type: 'Int', required: true }),
    acquiredAt: t.field({ type: 'DateTime', required: true }),
    notes: t.field({ type: 'String', required: false }),
    referenceUrl: t.field({ type: 'String', required: false }),
    monthlyPayment: t.field({ type: 'Decimal', required: false }),
    interestRate: t.field({ type: 'Decimal', required: false }),
  }),
});

// The details of an item that can be edited. Balances are changed separately.
const ItemUpdateInput = builder.inputType('ItemUpdateInput', {
  fields: (t) => ({
    name: t.field({ type: 'String', required: true }),
    typeId: t.field({ type: 'Int', required: true }),
    currencyId: t.field({ type: 'Int', required: true }),
    acquiredAt: t.field({ type: 'DateTime', required: true }),
    notes: t.field({ type: 'String', required: false }),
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
    // null means US dollars
    displayCurrency: t.relation('displayCurrency', { nullable: true }),
  }),
});

builder.prismaObject('Asset', {
  fields: (t) => ({
    id: t.exposeString('id'),
    name: t.exposeString('name'),
    value: t.expose('value', { type: 'Decimal' }),
    acquiredAt: t.expose('acquiredAt', { type: 'DateTime' }),
    notes: t.exposeString('notes', { nullable: true }),
    createdAt: t.expose('createdAt', { type: 'DateTime' }),
    updatedAt: t.expose('updatedAt', { type: 'DateTime' }),
    balanceDate: t.field({
      description: 'The date of the latest balance, which is the current value',
      type: 'DateTime',
      resolve: async (asset) => {
        const latest = await prisma.assetHistory.findFirst({
          where: { assetId: asset.id },
          orderBy: { timestamp: 'desc' },
          select: { timestamp: true },
        });
        return latest?.timestamp ?? asset.acquiredAt;
      },
    }),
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
    acquiredAt: t.expose('acquiredAt', { type: 'DateTime' }),
    notes: t.exposeString('notes', { nullable: true }),
    referenceUrl: t.exposeString('referenceUrl', { nullable: true }),
    monthlyPayment: t.expose('monthlyPayment', {
      type: 'Decimal',
      nullable: true,
    }),
    interestRate: t.expose('interestRate', { type: 'Decimal', nullable: true }),
    createdAt: t.expose('createdAt', { type: 'DateTime' }),
    updatedAt: t.expose('updatedAt', { type: 'DateTime' }),
    balanceDate: t.field({
      description: 'The date of the latest balance, which is the current value',
      type: 'DateTime',
      resolve: async (liability) => {
        const latest = await prisma.liabilityHistory.findFirst({
          where: { liabilityId: liability.id },
          orderBy: { timestamp: 'desc' },
          select: { timestamp: true },
        });
        return latest?.timestamp ?? liability.acquiredAt;
      },
    }),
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

// Totals over time, for the dashboard graph
const HistoryScale = builder.enumType('HistoryScale', {
  values: ['YEAR', 'MONTH', 'DAY'] as const,
});

const HistoryPointRef = builder.objectRef<HistoryPoint>('HistoryPoint');
HistoryPointRef.implement({
  fields: (t) => ({
    date: t.expose('date', { type: 'DateTime' }),
    asset: t.expose('asset', { type: 'Decimal' }),
    liability: t.expose('liability', { type: 'Decimal' }),
    networth: t.expose('networth', { type: 'Decimal' }),
  }),
});

const HistoryResultRef = builder.objectRef<HistoryResult>('HistoryResult');
HistoryResultRef.implement({
  description:
    "Totals in the user's display currency. Items without an exchange rate are left out and listed in excluded.",
  fields: (t) => ({
    currency: t.exposeString('currency'),
    points: t.field({ type: [HistoryPointRef], resolve: (r) => r.points }),
    excluded: t.exposeStringList('excluded'),
    ratesError: t.exposeString('ratesError', { nullable: true }),
  }),
});

const ItemKindEnum = builder.enumType('ItemKind', {
  values: ['ASSET', 'LIABILITY'] as const,
});

const ItemPointRef = builder.objectRef<ItemPoint>('ItemPoint');
ItemPointRef.implement({
  fields: (t) => ({
    date: t.expose('date', { type: 'DateTime' }),
    value: t.expose('value', { type: 'Decimal' }),
    converted: t.expose('converted', { type: 'Decimal', nullable: true }),
  }),
});

const ItemHistoryRef = builder.objectRef<ItemHistoryResult>('ItemHistory');
ItemHistoryRef.implement({
  description:
    "Every recorded balance of one item, oldest first. 'converted' is in the display currency and null where no exchange rate exists.",
  fields: (t) => ({
    name: t.exposeString('name'),
    currency: t.exposeString('currency'),
    displayCurrency: t.exposeString('displayCurrency'),
    points: t.field({ type: [ItemPointRef], resolve: (r) => r.points }),
    ratesError: t.exposeString('ratesError', { nullable: true }),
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
          orderBy: { name: 'asc' },
        }),
    }),
    liabilities: t.prismaField({
      description: "The signed-in user's liabilities",
      type: ['Liability'],
      resolve: (query, _root, _args, ctx) =>
        prisma.liability.findMany({
          ...query,
          where: { userId: requireUser(ctx) },
          orderBy: { name: 'asc' },
        }),
    }),
    assetTypes: t.prismaField({
      description: 'Get a list of asset types',
      type: ['AssetType'],
      resolve: (query, _root, _args, ctx) => {
        requireUser(ctx);
        return prisma.assetType.findMany({ ...query, orderBy: { id: 'asc' } });
      },
    }),
    liabilityTypes: t.prismaField({
      description: 'Get a list of liability types',
      type: ['LiabilityType'],
      resolve: (query, _root, _args, ctx) => {
        requireUser(ctx);
        return prisma.liabilityType.findMany({
          ...query,
          orderBy: { id: 'asc' },
        });
      },
    }),
    currencies: t.prismaField({
      description: 'Get a list of currencies',
      type: ['Currency'],
      resolve: (query, _root, _args, ctx) => {
        requireUser(ctx);
        return prisma.currency.findMany({ ...query, orderBy: { id: 'asc' } });
      },
    }),
    itemHistory: t.field({
      description: "The balances of one of the signed-in user's items over time",
      type: ItemHistoryRef,
      args: {
        kind: t.arg({ type: ItemKindEnum, required: true }),
        id: t.arg.string({ required: true }),
      },
      resolve: (_root, args, ctx) =>
        itemHistory(requireUser(ctx), args.kind, args.id),
    }),
    summary: t.field({
      description: "Today's totals in the signed-in user's display currency",
      type: HistoryResultRef,
      resolve: (_root, _args, ctx) => summary(requireUser(ctx)),
    }),
    history: t.field({
      description:
        "Totals of the signed-in user's assets and liabilities from one date to another: one point per period start, plus both ends",
      type: HistoryResultRef,
      args: {
        scale: t.arg({ type: HistoryScale, required: true }),
        from: t.arg({ type: 'DateTime', required: true }),
        to: t.arg({ type: 'DateTime', required: true }),
      },
      resolve: (_root, args, ctx) =>
        history(requireUser(ctx), args.from, args.to, args.scale),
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
      resolve: async (query, _root, args) => {
        if (!isEmailAllowed(args.data.email)) {
          throw userError(NOT_ALLOWED_MESSAGE, 'FORBIDDEN');
        }
        return prisma.user.create({
          ...query,
          data: {
            name: args.data.name,
            email: args.data.email,
            password: await bcrypt.hash(args.data.password, 10),
          },
        });
      },
    }),

    addAsset: t.prismaField({
      description: 'create a new asset, with its first balance, for the signed-in user',
      type: 'Asset',
      args: { data: t.arg({ type: AssetCreateInput, required: true }) },
      resolve: async (query, _root, args, ctx) => {
        const id = await createAsset(requireUser(ctx), args.data);
        return prisma.asset.findUniqueOrThrow({ ...query, where: { id } });
      },
    }),
    updateAssetBalance: t.prismaField({
      description:
        'add (or replace) the balance of an asset for one day. The current value becomes the latest balance',
      type: 'Asset',
      args: {
        id: t.arg.string({ required: true }),
        value: t.arg({ type: 'Decimal', required: true }),
        date: t.arg({ type: 'DateTime', required: true }),
      },
      resolve: async (query, _root, args, ctx) => {
        const userId = requireUser(ctx);
        await updateAssetBalance(userId, args.id, args.value, args.date);
        return prisma.asset.findUniqueOrThrow({
          ...query,
          where: { id: args.id },
        });
      },
    }),
    updateAsset: t.prismaField({
      description: "change an asset's details (not its balances)",
      type: 'Asset',
      args: {
        id: t.arg.string({ required: true }),
        data: t.arg({ type: ItemUpdateInput, required: true }),
      },
      resolve: async (query, _root, args, ctx) => {
        await updateAsset(requireUser(ctx), args.id, args.data);
        return prisma.asset.findUniqueOrThrow({
          ...query,
          where: { id: args.id },
        });
      },
    }),
    deleteAsset: t.prismaField({
      description: 'delete an asset and its history',
      type: 'Asset',
      args: { id: t.arg.string({ required: true }) },
      resolve: async (query, _root, args, ctx) => {
        const item = await prisma.asset.findFirst({
          ...query,
          where: { id: args.id, userId: requireUser(ctx) },
        });
        if (!item) throw notFound();
        await prisma.asset.delete({ where: { id: args.id } });
        return item;
      },
    }),

    addLiability: t.prismaField({
      description:
        'create a new liability, with its first balance, for the signed-in user',
      type: 'Liability',
      args: { data: t.arg({ type: LiabilityCreateInput, required: true }) },
      resolve: async (query, _root, args, ctx) => {
        const id = await createLiability(requireUser(ctx), args.data);
        return prisma.liability.findUniqueOrThrow({ ...query, where: { id } });
      },
    }),
    updateLiabilityBalance: t.prismaField({
      description:
        'add (or replace) the balance of a liability for one day. The current value becomes the latest balance',
      type: 'Liability',
      args: {
        id: t.arg.string({ required: true }),
        value: t.arg({ type: 'Decimal', required: true }),
        date: t.arg({ type: 'DateTime', required: true }),
      },
      resolve: async (query, _root, args, ctx) => {
        const userId = requireUser(ctx);
        await updateLiabilityBalance(userId, args.id, args.value, args.date);
        return prisma.liability.findUniqueOrThrow({
          ...query,
          where: { id: args.id },
        });
      },
    }),
    updateLiability: t.prismaField({
      description: "change a liability's details (not its balances)",
      type: 'Liability',
      args: {
        id: t.arg.string({ required: true }),
        data: t.arg({ type: ItemUpdateInput, required: true }),
      },
      resolve: async (query, _root, args, ctx) => {
        await updateLiability(requireUser(ctx), args.id, args.data);
        return prisma.liability.findUniqueOrThrow({
          ...query,
          where: { id: args.id },
        });
      },
    }),
    setDisplayCurrency: t.prismaField({
      description: 'choose the currency totals are shown in',
      type: 'User',
      args: { currencyId: t.arg.int({ required: true }) },
      resolve: async (query, _root, args, ctx) => {
        const userId = requireUser(ctx);
        const currency = await prisma.currency.findUnique({
          where: { id: args.currencyId },
        });
        if (!currency) throw userError('Choose a valid currency.');
        return prisma.user.update({
          ...query,
          where: { id: userId },
          data: { displayCurrencyId: currency.id },
        });
      },
    }),
    deleteLiability: t.prismaField({
      description: 'delete a liability and its history',
      type: 'Liability',
      args: { id: t.arg.string({ required: true }) },
      resolve: async (query, _root, args, ctx) => {
        const item = await prisma.liability.findFirst({
          ...query,
          where: { id: args.id, userId: requireUser(ctx) },
        });
        if (!item) throw notFound();
        await prisma.liability.delete({ where: { id: args.id } });
        return item;
      },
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
