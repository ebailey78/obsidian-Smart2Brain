import { defineConfig } from 'vitest/config';
import { resolve } from 'path';

export default defineConfig({
    test: {
        include: ['test/**/*.test.ts'],
        globals: true,
        environment: 'node',
        reporters: ['default'],
        coverage: {
            enabled: false,
        },
    },
    resolve: {
        alias: {
            '@src': resolve(__dirname, 'src'),
        },
    },
});
