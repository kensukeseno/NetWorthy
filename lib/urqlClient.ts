import { createClient, cacheExchange, fetchExchange } from 'urql';

// In the browser a relative address always reaches the server the page came from,
// whatever its host or port. On the server (while pages are rendered) a full
// address is needed.
const url =
  typeof window === 'undefined'
    ? `${process.env.NEXTAUTH_URL || 'http://localhost:3000'}/api/graphql`
    : '/api/graphql';

export const client = createClient({
  url,
  fetchOptions: {
    credentials: 'include', // send the session cookie
  },
  exchanges: [cacheExchange, fetchExchange], // required field
});
