import { changeBench, decodeBench, type BenchAction, type BenchResult } from './potting'

const DATABASE = 'mellow-potting.v1'
const STORE = 'bench'
const KEY = 'local'

function openBench(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1)
    let blocked = false
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onblocked = () => {
      blocked = true
      reject(new Error('另一扇小园窗口正在使用旧版记录'))
    }
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      if (blocked) {
        db.close()
        return
      }
      db.onversionchange = () => db.close()
      resolve(db)
    }
  })
}

/** 读最新档案、校验批次、写入整份新档案，按事务完成而非单次 put 的结果报成功。 */
export async function saveBench(action: BenchAction, canStart = () => true): Promise<BenchResult | undefined> {
  const db = await openBench()
  try {
    if (!canStart()) return
    return await new Promise<BenchResult | undefined>((resolve, reject) => {
      const transaction = db.transaction(STORE, 'readwrite')
      const store = transaction.objectStore(STORE)
      const request = store.get(KEY)
      let result: BenchResult | undefined
      let error: unknown
      request.onsuccess = () => {
        if (!canStart()) return
        try {
          const now = Date.now()
          const previous = decodeBench(request.result, now)
          result = changeBench(previous, action, now)
          if (result.bench !== previous) store.put(result.bench, KEY)
        } catch (cause) {
          error = cause
          transaction.abort()
        }
      }
      transaction.oncomplete = () => resolve(result)
      transaction.onabort = () => reject(error ?? transaction.error ?? new Error('盆栽记录没有写入'))
    })
  } finally {
    db.close()
  }
}
