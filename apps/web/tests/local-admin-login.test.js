import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { signInAsDemoAdmin } from '../src/demo-admin-login.js';

test('quick login delegates to the normal API login function', async () => {
    let passed = false;
    const user = {role:'NMC_ADMIN'};
    const result = await signInAsDemoAdmin(async (email, password) => {
        passed = email === 'admin@parklane.local' && typeof password === 'string' && password.length > 0;
        return user;
    });
    assert.ok(passed);
    assert.equal(result, user);
});

test('quick sign-in button is unconditional and uses the normal sign-in handler', async () => {
    const auth = await readFile(new URL('../src/Auth.jsx', import.meta.url), 'utf8');
    const signin = auth.slice(auth.indexOf('export function Login()'), auth.indexOf('export function Guard'));
    assert.match(signin, /onClick=\{quickLogin\}>\s*NMC Admin — Quick sign in/);
    assert.match(signin, /signIn\(\(\) => signInAsDemoAdmin\(login\)\)/);
    assert.match(signin, /nav\(staffLandingPath\(u\)/);
    assert.doesNotMatch(signin, /import\.meta\.env\.DEV|quickLoginAvailable|window\.location\.hostname|__PARKLANE_LOCAL_ADMIN_LOGIN__|__parklane\/local-admin-login/);
    const config = await readFile(new URL('../vite.config.js', import.meta.url), 'utf8');
    assert.doesNotMatch(config, /localAdminLoginPlugin|__PARKLANE_LOCAL_ADMIN_LOGIN__/);
});
