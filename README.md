# JS client for the KNEU RESTful API

[![Tests](https://github.com/berejant/kneu-api-js-client/actions/workflows/tests.yml/badge.svg)](https://github.com/berejant/kneu-api-js-client/actions/workflows/tests.yml)

A JavaScript library for working with the [KNEU RESTful API](http://docs.kneu.apiary.io/) from the browser.
It has no dependencies.

Before you start, get a `client_id` and a `client_secret` from the KNEU administrator and tell them the domain names of
your application: browsers can call the API only from the domains registered for it.

## Installation

    npm install kneu-api-client

With a bundler or in Node.js:

```javascript
import KneuApi from 'kneu-api-client';
// or
const KneuApi = require('kneu-api-client');
```

Or copy `src/kneuApiClient.js` to a public directory of your site and load it with a script tag, which defines the
global `KneuApi`:

```html
<script src="/js/kneuApiClient.js"></script>
```

## Getting an access token

The library needs an access token. Your server obtains it with the
[server authorization](https://kneu.docs.apiary.io/#/introduction/o-auth-2-0/%D0%B0%D0%B2%D1%82%D0%BE%D1%80%D0%B8%D0%B7%D0%B0%D1%86%D1%96%D1%8F-%D1%81%D0%B5%D1%80%D0%B2%D0%B5%D1%80%D0%B0)
request and passes it to the page:

```javascript
const api = new KneuApi('{ACCESS_TOKEN}');
```

### Integration with the PHP library

The [PHP library](https://github.com/berejant/kneu-api) (`kneu/api` 2.x) gets the token on the server, so the
`client_secret` never leaves it. Only the token is forwarded to the frontend.

    composer require kneu/api symfony/http-client nyholm/psr7

```php
<?php
// page.php
require __DIR__ . '/vendor/autoload.php';

use Nyholm\Psr7\Factory\Psr17Factory;
use Symfony\Component\HttpClient\HttpClient;
use Symfony\Component\HttpClient\Psr18Client;

// Check here that the visitor is signed in and may see this data (see the warning below)

$psr17Factory = new Psr17Factory();
$httpClient = new Psr18Client(HttpClient::create(['max_duration' => 20]), $psr17Factory, $psr17Factory);

$serverApi = Kneu\Api::createWithServerToken(
    $httpClient,
    $psr17Factory,
    $psr17Factory,
    getenv('KNEU_CLIENT_ID'),
    getenv('KNEU_CLIENT_SECRET'),
);
$accessToken = $serverApi->getAccessToken();

header('Cache-Control: private, no-store'); // the page contains a token
?>
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <title>KNEU faculties</title>
</head>
<body>
<ul id="faculties"></ul>

<script src="/js/kneuApiClient.js"></script>
<script>
    const api = new KneuApi(<?= json_encode($accessToken, JSON_HEX_TAG | JSON_THROW_ON_ERROR) ?>);

    api.getFaculties().then(faculties => {
        for (const faculty of faculties) {
            const item = document.createElement('li');
            item.textContent = faculty.name;
            document.getElementById('faculties').append(item);
        }
    }).catch(console.error);
</script>
</body>
</html>
```

> **Warning.** Anyone who can open the page can read the token and call the API with it until it expires, including
> `getStudents()`, which returns personal data. Forward the token only to signed-in users you trust with this data.
> For public pages, call the API on the server and send the browser only the data it needs.
> Never send the `client_secret` to the browser.

A token is valid for 2 hours and cannot be renewed. After that the methods reject with an error whose `status` is `403`:
get a new token from your server (for example, by reloading the page).

To work on behalf of a user (`getUser()`), get the token with `Kneu\Api::createWithOauthToken()` instead.

## Methods

All methods except `getContentRange()` are asynchronous and return a `Promise`.

### Lists

| Method | Returns | Filters |
| --- | --- | --- |
| `getFaculties()` | faculties | — |
| `getDepartments()` | departments with their `faculty` | `faculty_id` |
| `getTeachers()` | teachers with their `department` and `user` | `faculty_id`, `department_id`, `last_name` |
| `getSpecialties()` | specialties with their `faculty` | `faculty_id` |
| `getGroups()` | academic groups with their `specialty` | `faculty_id`, `specialty_id` |
| `getStudents()` | students with their `user` | `group_id`, `last_name`, `gradebook_id` |

`user` is present only if the teacher or the student has an account on the site.

Every list method takes the same optional arguments:

```javascript
await api.getTeachers();                       // all teachers
await api.getTeachers(limit);
await api.getTeachers(offset, limit);
await api.getTeachers({department_id: 21});    // filters
await api.getTeachers({department_id: [21, 22]}); // any of the values
await api.getTeachers(filters, limit);
await api.getTeachers(filters, offset, limit);
```

* `filters` — `object` — conditions from the table above. Filters that are `null` or `undefined` are ignored.
* `offset` — `integer` — how many items to skip, 0 by default.
* `limit` — `integer` — the maximum number of items to return, all by default.

The server returns at most 2000 items per request. The library sends as many requests as needed and returns the
complete list.

<details>
<summary>Response examples</summary>

`getFaculties()`

```json
[
  {
    "id": 1,
    "name": "Економіки та управління"
  }
]
```

`getDepartments()`

```json
[
  {
    "id": 53,
    "faculty_id": 3,
    "name": "Адміністративного та фінансового права",
    "faculty": {
      "id": 3,
      "name": "Юридичний інститут"
    }
  }
]
```

`getTeachers()`

```json
[
  {
    "id": 1105,
    "department_id": 21,
    "name": "Іваненко Іван Іванович",
    "first_name": "Іван",
    "middle_name": "Іванович",
    "last_name": "Іваненко",
    "image_url": "https://kneu.edu.ua/files/teacher/teacher_photo/thumbnail_1113333.jpg",
    "user": {
      "id": 5019,
      "login": "example@gmail.com"
    },
    "department": {
      "id": 21,
      "faculty_id": 3,
      "name": "Цивільного та трудового права"
    }
  }
]
```

`getSpecialties()`

```json
[
  {
    "id": 173,
    "faculty_id": 9,
    "code": "6.051",
    "name": "Економіка",
    "faculty": {
      "id": 9,
      "name": "Інститут інформаційних технологій в економіці"
    }
  }
]
```

`getGroups()`

```json
[
  {
    "id": 13293,
    "specialty_id": 33,
    "course": 2,
    "name": "ПР.-201",
    "specialty": {
      "id": 33,
      "faculty_id": 18,
      "code": "7.03040101",
      "name": "Правознавство"
    }
  }
]
```

`getStudents()`

```json
[
  {
    "id": 444,
    "group_id": 123,
    "gradebook_id": "999999",
    "sex": "male",
    "name": "Іваненко Павло Володимирович",
    "first_name": "Павло",
    "middle_name": "Володимирович",
    "last_name": "Іваненко",
    "birthdate": "1992-07-13",
    "user": {
      "id": 32664,
      "login": "example@gmail.com"
    }
  }
]
```

</details>

### Single entities

`getFaculty(id)`, `getDepartment(id)`, `getTeacher(id)`, `getSpecialty(id)`, `getGroup(id)`, `getStudent(id)`
return the entity with the given id. If there is none, they reject with an error whose `status` is `404`.

### `getUser()`

Returns the user the token was issued to: `id`, `email`, `name`, `last_name`, `first_name`, `middle_name`, `type`, and
the ids of the linked student (`student_id`, `group_id`) or teacher (`teacher_id`, `department_id`).
A server token has no user, so with it the method rejects with status `403`.

### `getContentRange(key)`

Returns the position of the last received page in the whole list. Call it after a list method.

```javascript
const students = await api.getStudents({group_id: 17867}, 10);
api.getContentRange('total'); // how many students the group has
api.getContentRange();        // {start: 0, end: 9, total: 25}
```

* `key` — `"start"`, `"end"` (indexes of the first and the last item of the page, from 0) or `"total"`.
  The value is `null` if it is unknown.
* Without `key` it returns an object with all three, or `{}` if they are unknown.

If you run several requests on one `KneuApi` object at the same time, the range is that of the one that finished last.

## Error handling

If a request fails, the promise rejects with an `Error`. For an error response of the server, `message` is the text
from the API and `status` is the HTTP status. If the server could not be reached, or the domain of the page is not
registered for your application, it is the `TypeError` of `fetch()`, without a `status`.

```javascript
try {
    for (const department of await api.getDepartments({faculty_id: 3})) {
        console.log(department.name);
    }
} catch (e) {
    if (e.status === 403) {
        // the token is invalid or has expired
    } else {
        console.error(e);
    }
}
```

## Upgrading from 1.x to 2.0

* The file moved from `kneuApiClient.js` to `src/kneuApiClient.js`: update script tags and direct imports.
  `import` and `require` by the package name work as before.
* Error responses reject the promise. In 1.x a single entity resolved with the `{error: "..."}` object, and a list
  resolved with an array that contained it.
* `limit` 0 returns an empty list (in 1.x, all entities). A `limit`, `offset` or `id` that is not a valid number is
  rejected.

## Development

Requires Node.js 22 or newer; there is nothing to install.

    npm test
    npm run test:coverage
