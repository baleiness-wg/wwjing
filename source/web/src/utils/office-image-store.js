const databaseName = "wwjing-office-images";
let databasePromise;

function database() {
  if (!databasePromise) {
    databasePromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(databaseName, 1);
      request.onupgradeneeded = () => {
        const store = request.result.createObjectStore("images", { keyPath: "id" });
        store.createIndex("roomId", "roomId");
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error("图片数据库被其他页面阻塞"));
    }).catch((error) => { databasePromise = null; throw error; });
  }
  return databasePromise;
}

async function transaction(mode, action) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("images", mode);
    let result;
    try { result = action(tx.objectStore("images")); }
    catch (error) { tx.abort(); reject(error); return; }
    tx.oncomplete = () => resolve(result?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error("图片保存失败"));
  });
}

export function getRoomImages(roomId) {
  return transaction("readonly", (store) => store.index("roomId").getAll(roomId));
}

export function saveImages(images) {
  return transaction("readwrite", (store) => { images.forEach((image) => store.put(image)); });
}

export function deleteImage(id) {
  return transaction("readwrite", (store) => store.delete(id));
}

export function deleteTopicImages(roomId, topicId) {
  return transaction("readwrite", (store) => {
    const request = store.index("roomId").openCursor(IDBKeyRange.only(roomId));
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      if (cursor.value.topicId === topicId) cursor.delete();
      cursor.continue();
    };
  });
}
