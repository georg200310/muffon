const databaseName = 'muffon'
const databaseVersion = 1
const storeName = 'files'

let databasePromise = null

function openDatabase () {
  if (databasePromise) {
    return databasePromise
  }

  databasePromise =
    new Promise(
      function (
        resolve,
        reject
      ) {
        const request = indexedDB.open(
          databaseName,
          databaseVersion
        )

        request.onupgradeneeded = function () {
          const database = request.result

          if (!database.objectStoreNames.contains(
            storeName
          )) {
            database.createObjectStore(
              storeName
            )
          }
        }

        request.onsuccess = function () {
          resolve(
            request.result
          )
        }

        request.onerror = function () {
          reject(
            request.error
          )
        }
      }
    )

  return databasePromise
}

async function runTransaction (
  mode,
  callback
) {
  const database =
    await openDatabase()

  return new Promise(
    function (
      resolve,
      reject
    ) {
      const transaction = database.transaction(
        storeName,
        mode
      )

      const store = transaction.objectStore(
        storeName
      )

      let result = null

      const request = callback(
        store
      )

      if (request) {
        request.onsuccess = function () {
          result = request.result
        }
      }

      transaction.oncomplete = function () {
        resolve(
          result
        )
      }

      transaction.onerror = function () {
        reject(
          transaction.error
        )
      }

      transaction.onabort = function () {
        reject(
          transaction.error
        )
      }
    }
  )
}

export function put (
  id,
  blob,
  details = {}
) {
  return runTransaction(
    'readwrite',
    function (
      store
    ) {
      return store.put(
        {
          blob,
          created: details.created ?? Date.now(),
          ...details
        },
        id
      )
    }
  )
}

export function get (
  id
) {
  return runTransaction(
    'readonly',
    function (
      store
    ) {
      return store.get(
        id
      )
    }
  )
}

export function remove (
  id
) {
  return runTransaction(
    'readwrite',
    function (
      store
    ) {
      return store.delete(
        id
      )
    }
  )
}
