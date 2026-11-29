import { createHash } from 'node:crypto';

export const hashText = (text: string) => createHash('sha256').update(text.replace(/\r\n/g, '\n')).digest('hex');
