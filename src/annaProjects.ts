// src/annaProjects.ts
//
// Projects Anna creates on request live in the Templates addon
// folder. A project is a name plus the set of project-memory files
// that were created while it was the active project — enough to
// group related files together and let "open <project name>" find
// its way back to them.
//
// Note: only the project's name and which file IDs belong to it are
// persisted. The files themselves (their raw bytes) still only live
// in project memory for the current session — see annaFiles.ts for
// why that's the deliberate boundary for now.

export interface AnnaProject {
  id: string;
  name: string;
  createdAt: number;
  fileIds: string[];
  /** The matching folder in Supabase, if the library is configured
   *  and signed in when this project was created (or later merged in
   *  from the cloud — see Workspace.tsx). `null`/absent means this
   *  project is local-only for now. */
  cloudFolderId?: string | null;
}

const STORAGE_KEY = "anna.templates.v1";

function readAll(): AnnaProject[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as AnnaProject[]) : [];
  } catch {
    return [];
  }
}

function writeAll(projects: AnnaProject[]) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(projects));
  } catch {
    // Storage full/unavailable — the project still exists for the
    // rest of this session, just won't survive a reload.
  }
}

export function loadProjects(): AnnaProject[] {
  return readAll();
}

/** Exact name match first, then falls back to "contains" so "open
 *  invoices" still finds a project named "Client Invoices". */
export function findProjectByName(
  projects: AnnaProject[],
  name: string
): AnnaProject | null {
  const wanted = name.trim().toLowerCase();

  return (
    projects.find((project) => project.name.toLowerCase() === wanted) ??
    projects.find((project) => project.name.toLowerCase().includes(wanted)) ??
    null
  );
}

export function createProject(
  projects: AnnaProject[],
  name: string
): { projects: AnnaProject[]; project: AnnaProject } {
  const project: AnnaProject = {
    id: `${name}-${Date.now()}`,
    name: name.trim(),
    createdAt: Date.now(),
    fileIds: [],
  };

  const next = [...projects, project];
  writeAll(next);

  return { projects: next, project };
}

export function attachFileToProject(
  projects: AnnaProject[],
  projectId: string,
  fileId: string
): AnnaProject[] {
  const next = projects.map((project) =>
    project.id === projectId
      ? {
          ...project,
          fileIds: project.fileIds.includes(fileId)
            ? project.fileIds
            : [...project.fileIds, fileId],
        }
      : project
  );

  writeAll(next);
  return next;
}

export function setProjectCloudFolderId(
  projects: AnnaProject[],
  projectId: string,
  cloudFolderId: string
): AnnaProject[] {
  const next = projects.map((project) =>
    project.id === projectId ? { ...project, cloudFolderId } : project
  );

  writeAll(next);
  return next;
}
