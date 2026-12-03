let database;

function openDrafts() {
	database ??= new Promise((resolve, reject) => {
		const opening = indexedDB.open("firefly-admin-drafts", 1);
		opening.onupgradeneeded = () =>
			opening.result.createObjectStore("documents");
		opening.onsuccess = () => resolve(opening.result);
		opening.onerror = () => reject(opening.error);
	}).catch((error) => {
		database = undefined;
		throw error;
	});
	return database;
}

async function draftRequest(mode, action) {
	const connection = await openDrafts();
	return new Promise((resolve, reject) => {
		const transaction = connection.transaction("documents", mode);
		const request = action(transaction.objectStore("documents"));
		transaction.oncomplete = () => resolve(request.result);
		transaction.onabort = () => reject(transaction.error);
	});
}

export function readDraft(kind, name) {
	return draftRequest("readonly", (documents) => documents.get([kind, name]));
}

export function storeDraft(kind, name, draft) {
	return draftRequest("readwrite", (documents) =>
		documents.put(draft, [kind, name]),
	);
}

export function removeDraft(kind, name) {
	return draftRequest("readwrite", (documents) =>
		documents.delete([kind, name]),
	);
}
