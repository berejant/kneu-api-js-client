(function () {
'use strict';

const API_URL = 'https://auth.kneu.edu.ua/api/';

class KneuApi {
    #accessToken;

    #contentRange = {};

    constructor(accessToken) {
        this.#accessToken = accessToken;
    }

    async getFaculties() {
        return this.#getEntityList('faculty', ...arguments)
    }

    async getDepartments() {
        return this.#getEntityList('department', ...arguments)
    }

    async getTeachers() {
        return this.#getEntityList('teacher', ...arguments)
    }

    async getSpecialties() {
        return this.#getEntityList('specialty', ...arguments)
    }

    async getGroups() {
        return this.#getEntityList('group', ...arguments)
    }

    async getStudents() {
        return this.#getEntityList('student', ...arguments)
    }

    async getFaculty() {
        return this.#getEntity('faculty', ...arguments)
    }

    async getDepartment() {
        return this.#getEntity('department', ...arguments)
    }

    async getTeacher() {
        return this.#getEntity('teacher', ...arguments)
    }

    async getSpecialty() {
        return this.#getEntity('specialty', ...arguments)
    }

    async getGroup() {
        return this.#getEntity('group', ...arguments)
    }

    async getStudent() {
        return this.#getEntity('student', ...arguments)
    }

    async getUser() {
        return (await this.#request('user/me')).data;
    }

    async #getEntity(entityName, entityId) {
        if (!/^[1-9]\d*$/.test(entityId)) {
            throw new Error('Wrong ' + entityName + ' id: ' + entityId);
        }

        return (await this.#request(entityName + '/' + entityId)).data;
    }

    async #getEntityList(entityName, filters, offset, limit) {
        let hasFilters = typeof filters === 'object' && filters !== null;
        // a copy: the object of the caller must stay as it is
        let params = hasFilters ? {...filters} : {};

        if (limit === undefined && offset === undefined) { // 1 args: limit or filter
            limit = hasFilters ? undefined : filters;
        } else if (limit === undefined) { // 2 args,
            // 2 args: filters and limit
            // 2 args: offset and limit
            limit = offset;
            offset = hasFilters ? undefined : filters;
        }

        limit = toInteger('limit', limit ?? params.limit);
        offset = toInteger('offset', offset ?? params.offset) ?? 0;
        delete params.limit;
        delete params.offset;

        let urlParams = buildQuery(params);
        let entitiesResultList = [];

        while (limit === undefined || limit > 0) {
            urlParams.set('offset', offset);
            if (limit !== undefined) {
                urlParams.set('limit', limit);
            }

            // the range comes with the page: this.#contentRange may already belong to a concurrent request
            let {data: entities, contentRange} = await this.#request(entityName + '?' + urlParams.toString());
            entitiesResultList = entitiesResultList.concat(entities);

            if (!entities.length || contentRange.end === undefined) {
                break;
            }

            offset = contentRange.end + 1;
            if (offset >= contentRange.total) {
                break;
            }

            if (limit !== undefined) {
                limit -= entities.length;
            }
        }

        return entitiesResultList;
    }

    async #request(uri) {
        let response = await fetch(API_URL + uri, {
            mode: 'cors',
            headers: {
                Authorization: 'Bearer ' + this.#accessToken,
            }
        });

        if (!response.ok) {
            throw await createHttpError(response);
        }

        let data = await response.json();
        let contentRange = parseContentRange(response.headers.get('Content-Range'));
        this.#contentRange = contentRange;

        return {data, contentRange};
    }

    getContentRange(key) {
        return key === undefined ? {...this.#contentRange} : (this.#contentRange[key] ?? null);
    }
}

function toInteger(name, value) {
    if (value === undefined || value === null) {
        return undefined;
    }

    let number = Number(value);
    if (value === '' || !Number.isInteger(number) || number < 0) {
        throw new Error('Wrong ' + name + ': ' + value);
    }

    return number;
}

// Arrays are sent as key[]=1&key[]=2 (SQL IN), the way the server (PHP) reads them. Empty values are skipped.
function buildQuery(params) {
    let urlParams = new URLSearchParams();

    for (let [key, value] of Object.entries(params)) {
        if (Array.isArray(value)) {
            value.forEach(item => urlParams.append(key + '[]', item));
        } else if (value !== undefined && value !== null) {
            urlParams.set(key, value);
        }
    }

    return urlParams;
}

function parseContentRange(contentRangeHeader) {
    let matches = /items\s*(\d+)-(\d+)\/(\d+)/.exec(contentRangeHeader);
    return matches ? {
        start: parseInt(matches[1], 10),
        end: parseInt(matches[2], 10),
        total: parseInt(matches[3], 10),
    } : {};
}

// The API answers errors with {"error": "message"}; a proxy in front of it may answer with HTML
async function createHttpError(response) {
    let message;
    try {
        message = (await response.json()).error;
    } catch {
        // not JSON: the HTTP status is all we know
    }

    let error = new Error(message || 'HTTP error ' + response.status);
    error.status = response.status;
    return error;
}

if (typeof module === 'object' && module.exports) {
    module.exports = KneuApi; // Node.js and bundlers
} else {
    globalThis.KneuApi = KneuApi; // <script> in a browser
}

})();
