import { PrismaClient } from '@prisma/client';

let prisma: PrismaClient;

declare global {
  // `var` is required here: it is how a global is declared in TypeScript
  // eslint-disable-next-line no-var
  var prisma: PrismaClient;
}

if (process.env.NODE_ENV === 'production') {
  prisma = new PrismaClient();
} else {
  if (!global.prisma) {
    global.prisma = new PrismaClient();
  }
  prisma = global.prisma;
}
export default prisma;
