import { createYoga } from 'graphql-yoga';
import { type NextRequest } from 'next/server';
import { getToken } from 'next-auth/jwt';
import { schema } from '../../../pothos/schema';
import type { GraphQLContext } from '../../../pothos/builder';

const yoga = createYoga<{ req: NextRequest }, GraphQLContext>({
  schema: schema,
  graphqlEndpoint: '/api/graphql',
  fetchAPI: { Request, Response },
  // Identify the signed-in user from the NextAuth session cookie
  context: async ({ req }): Promise<GraphQLContext> => {
    const token = await getToken({ req });
    return { userId: token?.id ?? null };
  },
});

async function handle(request: NextRequest) {
  return yoga.handleRequest(request, { req: request });
}

export { handle as GET, handle as POST };
