'use strict';

const {test, describe, beforeEach, afterEach} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const KneuApi = require('..');

const originalFetch = globalThis.fetch;
let requests;
let api;

function json(body, {status = 200, range} = {}) {
    return new Response(JSON.stringify(body), {status, headers: range ? {'Content-Range': range} : {}});
}

/** Answers the requests with the given responses, in order */
function mockResponses(...responses) {
    globalThis.fetch = async (url, init) => {
        requests.push({url: new URL(url), init});
        assert.ok(responses.length, 'unexpected request: ' + url);
        return responses.shift();
    };
}

/** Works like the server: pages of `total` items, at most `maxLimit` each */
function mockServer(total, maxLimit = 2000) {
    globalThis.fetch = async (url, init) => {
        url = new URL(url);
        requests.push({url, init});
        const start = Number(url.searchParams.get('offset') ?? 0);
        const limit = Math.min(Number(url.searchParams.get('limit') ?? maxLimit), maxLimit);
        const items = [];
        for (let id = start; id < Math.min(start + limit, total); id++) {
            items.push({id});
        }
        const end = Math.max(start, Math.min(total - 1, start + limit - 1));
        return json(items, {status: 206, range: `items ${start}-${end}/${total}`});
    };
}

const queries = () => requests.map(({url}) => decodeURIComponent(url.search));
const ids = list => list.map(({id}) => id);

beforeEach(() => {
    requests = [];
    api = new KneuApi('TOKEN');
});

afterEach(() => {
    globalThis.fetch = originalFetch;
});

describe('single entities', () => {
    for (const [method, entity] of Object.entries({
        getFaculty: 'faculty',
        getDepartment: 'department',
        getTeacher: 'teacher',
        getSpecialty: 'specialty',
        getGroup: 'group',
        getStudent: 'student',
    })) {
        test(`${method}() requests ${entity}/<id>`, async () => {
            mockResponses(json({id: 7}));

            assert.deepEqual(await api[method](7), {id: 7});
            assert.equal(requests[0].url.href, `https://auth.kneu.edu.ua/api/${entity}/7`);
            assert.equal(requests[0].init.headers.Authorization, 'Bearer TOKEN');
        });
    }

    test('getUser() requests user/me', async () => {
        mockResponses(json({id: 1, type: 'simple'}));

        assert.deepEqual(await api.getUser(), {id: 1, type: 'simple'});
        assert.equal(requests[0].url.href, 'https://auth.kneu.edu.ua/api/user/me');
    });

    test('a numeric string is a valid id', async () => {
        mockResponses(json({id: 7}));
        assert.deepEqual(await api.getFaculty('7'), {id: 7});
    });

    for (const id of [undefined, null, 0, '', -1, 1.5, 'abc', '1/../../user/me']) {
        test(`id ${JSON.stringify(id)} is rejected without a request`, async () => {
            mockResponses();
            await assert.rejects(api.getFaculty(id), /Wrong faculty id/);
            assert.equal(requests.length, 0);
        });
    }
});

describe('lists', () => {
    for (const [method, entity] of Object.entries({
        getFaculties: 'faculty',
        getDepartments: 'department',
        getTeachers: 'teacher',
        getSpecialties: 'specialty',
        getGroups: 'group',
        getStudents: 'student',
    })) {
        test(`${method}() requests ${entity}`, async () => {
            mockServer(2);

            assert.deepEqual(ids(await api[method]()), [0, 1]);
            assert.equal(requests[0].url.pathname, `/api/${entity}`);
        });
    }

    for (const [name, args, query] of [
        ['(limit)', [5], '?offset=0&limit=5'],
        ['(offset, limit)', [10, 5], '?offset=10&limit=5'],
        ['(filters)', [{faculty_id: 3}], '?faculty_id=3&offset=0'],
        ['(filters, limit)', [{faculty_id: 3}, 5], '?faculty_id=3&offset=0&limit=5'],
        ['(filters, offset, limit)', [{faculty_id: 3}, 10, 5], '?faculty_id=3&offset=10&limit=5'],
        ['(null, offset, limit)', [null, 10, 5], '?offset=10&limit=5'],
        ['limit and offset inside filters', [{offset: 10, limit: 5}], '?offset=10&limit=5'],
        ['offset inside filters, limit as an argument', [{offset: 10}, 5], '?offset=10&limit=5'],
        ['arguments win over filters', [{offset: 1, limit: 2}, 10, 5], '?offset=10&limit=5'],
        ['an array filter', [{group_id: [1, 2]}], '?group_id[]=1&group_id[]=2&offset=0'],
        ['empty filters are skipped', [{group_id: undefined, last_name: null}], '?offset=0'],
    ]) {
        test(`arguments: ${name}`, async () => {
            mockServer(100);
            await api.getTeachers(...args);
            assert.deepEqual(queries(), [query]);
        });
    }

    test('requests pages until the total is reached', async () => {
        mockServer(5, 2);

        assert.deepEqual(ids(await api.getStudents()), [0, 1, 2, 3, 4]);
        assert.deepEqual(queries(), ['?offset=0', '?offset=2', '?offset=4']);
    });

    test('requests pages until the limit is reached', async () => {
        mockServer(10, 2);

        assert.deepEqual(ids(await api.getStudents(1, 3)), [1, 2, 3]);
        assert.deepEqual(queries(), ['?offset=1&limit=3', '?offset=3&limit=1']);
    });

    test('an empty list', async () => {
        mockServer(0);
        assert.deepEqual(await api.getStudents(), []);
        assert.equal(requests.length, 1);
    });

    test('stops on an empty page even if the total promises more', async () => {
        mockResponses(json([], {status: 206, range: 'items 0-0/9'}));
        assert.deepEqual(await api.getStudents(), []);
    });

    test('a response without Content-Range is the whole list', async () => {
        mockResponses(json([{id: 1}]));
        assert.deepEqual(await api.getFaculties(), [{id: 1}]);
    });

    test('limit 0 is an empty list, not all entities', async () => {
        mockServer(5);
        assert.deepEqual(await api.getStudents(0), []);
        assert.equal(requests.length, 0);
    });

    for (const value of [-1, 1.5, '', 'abc']) {
        test(`limit ${JSON.stringify(value)} is rejected`, async () => {
            await assert.rejects(api.getStudents(value), /Wrong limit/);
        });
    }

    test('does not change the filters of the caller', async () => {
        mockServer(5);
        const filters = {group_id: 1, offset: 1, limit: 2};
        await api.getStudents(filters);
        assert.deepEqual(filters, {group_id: 1, offset: 1, limit: 2});
    });

    test('concurrent lists do not mix their pages', async () => {
        const totals = {'/api/teacher': 6, '/api/student': 3};
        globalThis.fetch = async url => {
            url = new URL(url);
            const total = totals[url.pathname];
            const start = Number(url.searchParams.get('offset'));
            const end = Math.min(start + 1, total - 1);
            const items = [];
            for (let id = start; id <= end; id++) {
                items.push({id});
            }
            return json(items, {status: 206, range: `items ${start}-${end}/${total}`});
        };

        const [teachers, students] = await Promise.all([api.getTeachers(), api.getStudents()]);
        assert.deepEqual(ids(teachers), [0, 1, 2, 3, 4, 5]);
        assert.deepEqual(ids(students), [0, 1, 2]);
    });
});

describe('getContentRange()', () => {
    test('is empty before the first request', () => {
        assert.deepEqual(api.getContentRange(), {});
        assert.equal(api.getContentRange('total'), null);
    });

    test('returns the range of the last request, zeros included', async () => {
        mockServer(5);
        await api.getStudents(2);
        assert.deepEqual(api.getContentRange(), {start: 0, end: 1, total: 5});
        assert.equal(api.getContentRange('start'), 0);
        assert.equal(api.getContentRange('end'), 1);
        assert.equal(api.getContentRange('total'), 5);
    });
});

describe('errors', () => {
    test('an API error rejects with its message and status', async () => {
        mockResponses(json({error: 'Access denied'}, {status: 403}));
        await assert.rejects(api.getStudents(), {name: 'Error', message: 'Access denied', status: 403});
    });

    test('an error that is not JSON', async () => {
        mockResponses(new Response('<html>Bad gateway</html>', {status: 502}));
        await assert.rejects(api.getFaculty(1), {message: 'HTTP error 502', status: 502});
    });

    test('a network error is passed through', async () => {
        const failure = new TypeError('Failed to fetch');
        globalThis.fetch = async () => { throw failure; };
        await assert.rejects(api.getFaculty(1), failure);
    });
});

test('works as a browser <script> without CommonJS', () => {
    const context = vm.createContext({});
    vm.runInContext(fs.readFileSync(require.resolve('..'), 'utf8'), context);
    assert.equal(vm.runInContext('typeof KneuApi', context), 'function');
    assert.equal(vm.runInContext('typeof new KneuApi("TOKEN").getUser', context), 'function');
});

test('can be imported as an ES module', async () => {
    assert.equal((await import('../src/kneuApiClient.js')).default, KneuApi);
});
