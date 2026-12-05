"use strict";

const pinDialog=$("pin-dialog");
const notesDialog=$("notes-dialog");
const notesForm=$("notes-form");
const noteFiles=$("note-image");
const removeNoteImage=$("note-remove-image");
const notesFeedback=$("notes-feedback");
const noteUrls=[];
const imageTypes=new Set(["image/jpeg","image/png","image/webp"]);
const pinRoles=new Map([
  ["4fc82b26aecb47d2868c4efbe3581732a3e7cbcc6c2efb32062c08170a05eeb8","reader"],
  ["e0850a775c17a87060c0cf6efad1020e0cbef5a44ba942bef6add5776598de53","moderator"]
]);

let accessRole=null;
let accessRevision=0;
let databaseStarted=false;
let notesDatabase;
let editingNote=null;
let notesRequest=0;

function isModerator(){
  return accessRole==="moderator";
}

function resetNoteEditor(){
  editingNote=null;
  notesForm.reset();
  $("note-form-heading").textContent="Новая карточка";
  $("note-reset").hidden=true;
  removeNoteImage.disabled=true;
  removeNoteImage.parentElement.hidden=true;
}

function lockReference(){
  accessRevision++;
  accessRole=null;
  resetNoteEditor();
  clearNotesView();
  notesFeedback.textContent="";
  $("notes-controls").hidden=true;
  showHome();
  document.body.classList.add("locked");
  $("pin-form").reset();
  $("pin-feedback").textContent="";
  pinDialog.showModal();
}

$("pin-form").addEventListener("submit",async event=>{
  event.preventDefault();
  const submit=event.currentTarget.querySelector("[type=submit]");
  submit.disabled=true;
  try{
    const code=$("app-pin").value;
    const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(code));
    const hash=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,"0")).join("");
    const role=pinRoles.get(hash);
    if(!role){
      $("pin-feedback").textContent="Неверный PIN-код.";
      $("app-pin").select();
      return;
    }
    accessRevision++;
    accessRole=role;
    document.body.classList.remove("locked");
    $("pin-form").reset();
    $("pin-feedback").textContent="";
    pinDialog.close();
    if(!databaseStarted){
      databaseStarted=true;
      loadDatabase();
    }
  }catch(error){
    $("pin-feedback").textContent="Не удалось проверить PIN-код.";
  }finally{
    submit.disabled=false;
  }
});

pinDialog.addEventListener("cancel",event=>event.preventDefault());
$("lock-app").addEventListener("click",lockReference);

function openNotesDatabase(){
  if(!notesDatabase){
    notesDatabase=new Promise((resolve,reject)=>{
      const request=indexedDB.open("rg-personal-notes",1);
      request.onupgradeneeded=()=>request.result.createObjectStore("notes",{keyPath:"id",autoIncrement:true});
      request.onsuccess=()=>resolve(request.result);
      request.onerror=()=>reject(request.error);
      request.onblocked=()=>reject(new Error("База карточек открыта в другом окне."));
    }).catch(error=>{
      notesDatabase=null;
      throw error;
    });
  }
  return notesDatabase;
}

async function notesOperation(mode,operation,revision){
  const database=await openNotesDatabase();
  if(mode==="readwrite"&&(!isModerator()||revision!==accessRevision)){
    throw new Error("Сеанс модератора завершён.");
  }
  return new Promise((resolve,reject)=>{
    const transaction=database.transaction("notes",mode);
    const request=operation(transaction.objectStore("notes"));
    transaction.oncomplete=()=>resolve(request.result);
    transaction.onabort=()=>reject(transaction.error||new Error("Операция отменена."));
    transaction.onerror=()=>reject(transaction.error);
  });
}

function clearNotesView(){
  $("notes-list").textContent="";
  for(const url of noteUrls)URL.revokeObjectURL(url);
  noteUrls.length=0;
}

function noteButton(label,action){
  const button=document.createElement("button");
  button.type="button";
  button.textContent=label;
  button.addEventListener("click",action);
  return button;
}

function editNote(note){
  if(!isModerator())return;
  resetNoteEditor();
  editingNote=note;
  $("note-form-heading").textContent="Редактирование карточки";
  $("note-title").value=note.title;
  $("note-body").value=note.body;
  $("note-reset").hidden=false;
  removeNoteImage.disabled=!note.image;
  removeNoteImage.parentElement.hidden=!note.image;
  $("note-title").focus();
}

function renderNote(note){
  const item=document.createElement("details");
  item.className="note-item";
  const heading=document.createElement("summary");
  heading.textContent=note.title;
  const body=document.createElement("p");
  body.className="note-body";
  body.textContent=note.body;
  item.appendChild(heading);
  item.appendChild(body);

  if(note.image instanceof Blob){
    const url=URL.createObjectURL(note.image);
    noteUrls.push(url);
    const image=document.createElement("img");
    image.src=url;
    image.alt="";
    image.loading="lazy";
    const button=noteButton("Увеличить фото",()=>showPhotoViewer(url,note.title));
    button.className="note-photo";
    button.setAttribute("aria-label","Увеличить фото");
    button.textContent="";
    button.appendChild(image);
    item.appendChild(button);
  }

  if(isModerator()){
    const actions=document.createElement("div");
    actions.className="note-actions";
    const edit=noteButton("Редактировать",()=>editNote(note));
    const remove=noteButton("Удалить",()=>{
      if(!isModerator())return;
      actions.replaceChildren(noteButton("Подтвердить удаление",async event=>{
        const button=event.currentTarget;
        button.disabled=true;
        const revision=accessRevision;
        try{
          await notesOperation("readwrite",store=>store.delete(note.id),revision);
          if(revision!==accessRevision)return;
          if(editingNote&&editingNote.id===note.id)resetNoteEditor();
          notesFeedback.textContent="Карточка удалена.";
          await refreshNotes();
        }catch(error){
          if(revision===accessRevision)notesFeedback.textContent="Не удалось удалить карточку.";
          button.disabled=false;
        }
      }),noteButton("Отмена",()=>actions.replaceChildren(edit,remove)));
    });
    actions.appendChild(edit);
    actions.appendChild(remove);
    item.appendChild(actions);
  }
  return item;
}

async function refreshNotes(){
  const request=++notesRequest;
  const revision=accessRevision;
  if(!notesDialog.open||!accessRole)return;
  try{
    const notes=await notesOperation("readonly",store=>store.getAll());
    if(request!==notesRequest||revision!==accessRevision||!notesDialog.open)return;
    clearNotesView();
    if(!notes.length)$("notes-list").textContent="Сохранённых карточек пока нет.";
    notes.reverse().forEach(note=>$("notes-list").appendChild(renderNote(note)));
  }catch(error){
    if(request===notesRequest&&revision===accessRevision&&notesDialog.open){
      notesFeedback.textContent="Не удалось открыть карточки на этом устройстве.";
    }
  }
}

async function validateNoteImage(file){
  if(!imageTypes.has(file.type)||file.size>5*1024*1024||file.size===0){
    throw new Error("Выберите непустое фото JPEG, PNG или WebP размером до 5 МБ.");
  }
  const url=URL.createObjectURL(file);
  const image=new Image();
  try{
    await new Promise((resolve,reject)=>{
      image.onload=resolve;
      image.onerror=()=>reject(new Error("Не удалось открыть выбранное фото."));
      image.src=url;
    });
    if(image.naturalWidth*image.naturalHeight>24000000){
      throw new Error("Разрешение фото превышает 24 мегапикселя.");
    }
  }finally{
    URL.revokeObjectURL(url);
  }
}

notesForm.addEventListener("submit",async event=>{
  event.preventDefault();
  if(!isModerator())return;
  const title=$("note-title").value.trim();
  const body=$("note-body").value.trim();
  if(!title||!body){
    notesFeedback.textContent="Введите название и текст карточки.";
    return;
  }
  const revision=accessRevision;
  const previous=editingNote;
  const button=notesForm.querySelector("[type=submit]");
  const file=noteFiles.files[0];
  const note={title,body,image:previous&&!removeNoteImage.checked?previous.image:null};
  if(previous)note.id=previous.id;
  button.disabled=true;
  $("note-reset").disabled=true;
  try{
    if(file){
      try{
        await validateNoteImage(file);
      }catch(error){
        if(revision===accessRevision)notesFeedback.textContent=error.message;
        return;
      }
      note.image=file;
    }
    await notesOperation("readwrite",store=>store.put(note),revision);
    if(revision!==accessRevision)return;
    resetNoteEditor();
    notesFeedback.textContent="Карточка сохранена на этом устройстве.";
    await refreshNotes();
  }catch(error){
    if(revision===accessRevision){
      notesFeedback.textContent="Не удалось сохранить карточку. Проверьте свободное место.";
    }
  }finally{
    button.disabled=false;
    $("note-reset").disabled=false;
  }
});

$("note-reset").addEventListener("click",resetNoteEditor);
$("open-notes").addEventListener("click",()=>{
  if(!accessRole||notesDialog.open)return;
  $("notes-controls").hidden=!isModerator();
  notesDialog.showModal();
  refreshNotes();
});
$("close-notes").addEventListener("click",()=>notesDialog.close());
notesDialog.addEventListener("close",clearNotesView);

lockReference();
