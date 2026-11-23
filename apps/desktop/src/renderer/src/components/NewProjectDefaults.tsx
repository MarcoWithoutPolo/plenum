import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import {
  DEFAULT_PERMISSIONS,
  PRESET_NAMES,
  withChanges,
  type NewProjectSettings,
  type Preset,
} from '@plenum/shared';
import { Button } from './bits';
import {
  PermissionPicker,
  Segmented,
  Switch,
  TeamEditor,
  defaultRouting,
  inputClass,
} from './form';
import { PresetDetails, PresetPicker, changeOf } from './presets';
import { api } from '@/lib/api';
import { useApp } from '@/lib/store';
import { settle } from '@/lib/settle';

/**
 * Settings → New projects (1.1): what every new project starts with. A project copies these
 * when it's made; changing them later never touches a project that already exists.
 */
export function NewProjectDefaults({
  settings,
  onSave,
}: {
  settings: NewProjectSettings | undefined;
  onSave: (patch: Partial<NewProjectSettings>) => Promise<unknown>;
}) {
  const providers = useApp((s) => s.providers);
  const ready = providers.filter((p) => p.auth === 'signed_in');
  const [open, setOpen] = useState(false);
  const [folder, setFolder] = useState<string | null>(null);
  if (!settings) return <div className="px-4 py-3 text-[12.5px] text-faint">Loading…</div>;
  const values = withChanges(settings.preset, settings.custom);
  const save = (patch: Partial<NewProjectSettings>) => settle(onSave(patch));
  const shownFolder = folder ?? settings.folder ?? '';
  return (
    <>
      <div className="flex flex-col gap-3 px-4 py-3.5">
        <span>
          <span className="block text-[13.5px] font-medium">Preset</span>
          <span className="block text-[12px] text-faint">
            How projects run: how much is reviewed, when they ask you, how much runs at once.
          </span>
        </span>
        <PresetPicker
          value={settings.preset}
          changed={values.changed.length > 0}
          onChange={(preset: Preset) => save({ preset, custom: {} })}
        />
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="inline-flex w-fit items-center gap-1 text-[12.5px] font-semibold text-muted hover:text-ink"
        >
          <ChevronDown className={`size-3.5 transition ${open ? '' : '-rotate-90'}`} aria-hidden />
          Customize
          {values.changed.length > 0 && (
            <span className="font-normal text-faint">· {values.changed.length} changed</span>
          )}
        </button>
        {open && (
          <div className="@container flex flex-col gap-3">
            <PresetDetails
              values={values}
              onChange={(key, value) =>
                save({ custom: changeOf(settings.preset, settings.custom, key, value) })
              }
            />
            {values.changed.length > 0 && (
              <Button size="sm" className="w-fit" onClick={() => save({ custom: {} })}>
                Back to {PRESET_NAMES[settings.preset]} as it is
              </Button>
            )}
          </div>
        )}
      </div>

      <div className="flex flex-col gap-3 px-4 py-3.5">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <span className="min-w-0 flex-1 basis-60">
            <span className="block text-[13.5px] font-medium">Team</span>
            <span className="block text-[12px] text-faint">
              {settings.team
                ? 'Your own order for each job. If one is out of usage, the next takes over.'
                : 'The best AI for each job from what you have signed in, by measured results.'}
            </span>
          </span>
          <Segmented
            label="Team"
            value={settings.team ? 'own' : 'ranked'}
            onChange={(v) => save({ team: v === 'own' ? defaultRouting(ready) : null })}
            options={[
              { value: 'ranked', label: 'Best for each job' },
              { value: 'own', label: 'My own order' },
            ]}
          />
        </div>
        {settings.team && (
          <TeamEditor routing={settings.team} onChange={(team) => save({ team })} />
        )}
      </div>

      <div className="flex flex-col gap-3 px-4 py-3.5">
        <span>
          <span className="block text-[13.5px] font-medium">Permissions</span>
          <span className="block text-[12px] text-faint">
            What builders may do in new projects. Planners and reviewers only read.
          </span>
        </span>
        <PermissionPicker
          value={settings.permissions ?? DEFAULT_PERMISSIONS}
          onChange={(permissions) => save({ permissions })}
          projectName="new projects"
        />
      </div>

      <form
        className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3"
        onSubmit={(e) => {
          e.preventDefault();
          save({ folder: shownFolder.trim() || null });
          setFolder(null);
        }}
      >
        <span className="min-w-0 flex-1 basis-60">
          <span className="block text-[13.5px] font-medium">Projects folder</span>
          <span className="block text-[12px] text-faint">
            Where a new folder is made when you start from scratch.
          </span>
        </span>
        <div className="flex min-w-0 flex-1 basis-72 items-center gap-2">
          <input
            value={shownFolder}
            onChange={(e) => setFolder(e.target.value)}
            placeholder="Documents\Plenum Projects"
            aria-label="Projects folder"
            title={shownFolder}
            spellCheck={false}
            className={`${inputClass} min-w-0 font-mono text-[12px]`}
          />
          <Button
            onClick={async () => {
              const p = await api().projects.pickRepo();
              if (p) save({ folder: p });
            }}
          >
            Change
          </Button>
          {folder !== null && folder !== (settings.folder ?? '') && (
            <Button type="submit" variant="primary">
              Save
            </Button>
          )}
        </div>
      </form>

      <label className="flex cursor-pointer items-center gap-4 px-4 py-3">
        <span className="min-w-0 flex-1">
          <span className="block text-[13.5px] font-medium">Suggest Quick task</span>
          <span className="block text-[12px] text-faint">
            For a short goal that reads like one change ("fix the footer link"): one task, no
            planning.
          </span>
        </span>
        <Switch
          label="Suggest Quick task"
          checked={settings.suggestQuick}
          onChange={(suggestQuick) => save({ suggestQuick })}
        />
      </label>
    </>
  );
}
