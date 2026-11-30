// The v1.1 program editor (spec §7.2): a plain textarea-backed edit
// surface with a highlighted overlay, line numbers, run-all /
// run-selection, saved-program open/save, syntax-error marks and
// register-driven unsupported-command warnings. The worker remains
// the only parser/planner; this component renders what it returns.
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Button,
  FieldError,
  Input,
  Label,
  TextArea,
  TextField,
} from '../../components';
import { dataApi } from '../../../worker/client';
import type { Program, ProgramEvent } from '../../../worker/api';
import { pt } from '../../program-strings';
import { highlightLine } from './highlight';
import styles from './program.module.css';

export interface EditorRunResult {
  unsupported: string[];
  output: ProgramEvent[];
}

export function ProgramEditor({
  text,
  onTextChange,
  projectId,
  disabled,
  onRun,
}: {
  text: string;
  onTextChange: (text: string) => void;
  projectId: string;
  disabled: boolean;
  onRun: (text: string) => Promise<EditorRunResult>;
}) {
  const areaRef = useRef<HTMLTextAreaElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const numbersRef = useRef<HTMLDivElement | null>(null);
  const [programs, setPrograms] = useState<Program[]>([]);
  const [name, setName] = useState('');
  const [status, setStatus] = useState('');
  const [syntax, setSyntax] = useState<{ line: number; column: number; message: string } | null>(null);
  const [warnings, setWarnings] = useState<
    { line: number; command: string; targetVersion: string | null }[]
  >([]);
  const [ranUnsupported, setRanUnsupported] = useState<string[]>([]);
  const [output, setOutput] = useState<ProgramEvent[]>([]);
  const [selection, setSelection] = useState('');

  useEffect(() => {
    let live = true;
    void dataApi.listPrograms(projectId).then((rows) => {
      if (live) setPrograms(rows);
    });
    return () => {
      live = false;
    };
  }, [projectId]);

  useEffect(() => {
    if (text.trim() === '') {
      setSyntax(null);
      setWarnings([]);
      return;
    }
    let live = true;
    const timer = window.setTimeout(() => {
      void dataApi.checkProgram(text, projectId).then((check) => {
        if (!live) return;
        setSyntax(check.syntax);
        setWarnings(check.warnings);
      }).catch(() => {
        if (!live) return;
        setSyntax(null);
        setWarnings([]);
      });
    }, 150);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [text, projectId]);

  const lines = useMemo(() => text.split('\n'), [text]);
  const warningLines = useMemo(() => new Set(warnings.map((w) => w.line)), [warnings]);

  async function run(source: string): Promise<void> {
    setStatus('');
    try {
      const result = await onRun(source);
      setRanUnsupported(result.unsupported);
      setOutput(result.output);
    } catch (e) {
      setRanUnsupported([]);
      setOutput([]);
      setStatus(e instanceof Error ? e.message : String(e));
    }
  }

  async function save(): Promise<void> {
    const trimmed = name.trim();
    if (trimmed === '') return;
    await dataApi.saveProgram(projectId, trimmed, text);
    setPrograms(await dataApi.listPrograms(projectId));
    setStatus(pt.editor.saved);
  }

  return (
    <section className={styles.editor} aria-label="Program editor">
      <div className={styles.toolbar}>
        <Button onPress={() => void run(text)} isDisabled={disabled || text.trim() === ''}>
          {pt.editor.runAll}
        </Button>
        <Button
          onPress={() => void run(selection)}
          isDisabled={disabled || selection.trim() === ''}
        >
          {pt.editor.runSelection}
        </Button>
        <TextField value={name} onChange={setName} isDisabled={disabled}>
          <Label>{pt.editor.programName}</Label>
          <Input />
        </TextField>
        <Button onPress={() => void save()} isDisabled={disabled || name.trim() === ''}>
          {pt.editor.saveProgram}
        </Button>
      </div>
      {programs.length > 0 && (
        <div className={styles.programs} aria-label={pt.editor.openProgram}>
          {programs.map((program) => (
            <Button
              key={program.id}
              onPress={() => {
                onTextChange(program.text);
                setName(program.name);
              }}
              isDisabled={disabled}
            >
              {program.name}
            </Button>
          ))}
        </div>
      )}
      <TextField value={text} onChange={onTextChange} isDisabled={disabled}>
        <Label>{pt.editor.label}</Label>
        <div className={styles.surface}>
          <div ref={numbersRef} className={styles.numbers} aria-hidden="true">
            {lines.map((_, i) => i + 1).join('\n')}
          </div>
          <div className={styles.codeArea}>
            <div ref={overlayRef} className={styles.overlay} aria-hidden="true">
              {lines.map((line, index) => {
                const lineNo = index + 1;
                const cls = [
                  styles.line,
                  syntax?.line === lineNo ? styles.errorLine : '',
                  warningLines.has(lineNo) ? styles.warnLine : '',
                ].join(' ');
                return (
                  <div key={lineNo} className={cls}>
                    {highlightLine(line).map((token, tokenIndex) => (
                      <span key={tokenIndex} className={styles[token.kind]}>
                        {token.text}
                      </span>
                    ))}
                  </div>
                );
              })}
            </div>
            <TextArea
              ref={areaRef}
              className={styles.input ?? ''}
              rows={10}
              spellCheck={false}
              onSelect={(e) => {
                const target = e.currentTarget;
                setSelection(text.slice(target.selectionStart, target.selectionEnd));
              }}
              onScroll={(e) => {
                const target = e.currentTarget;
                if (overlayRef.current !== null) {
                  overlayRef.current.style.transform = `translate(${-target.scrollLeft}px, ${-target.scrollTop}px)`;
                }
                if (numbersRef.current !== null) {
                  numbersRef.current.style.transform = `translateY(${-target.scrollTop}px)`;
                }
              }}
            />
          </div>
        </div>
        {syntax !== null && (
          <FieldError>
            {pt.editor.syntaxPrefix} {syntax.line}: {syntax.message}
          </FieldError>
        )}
      </TextField>
      {(syntax !== null || warnings.length > 0) && (
        <div className={styles.warnings} role="region" aria-label={pt.editor.warnings}>
          {syntax !== null && (
            <p>
              {pt.editor.syntaxPrefix} {syntax.line}, column {syntax.column}: {syntax.message}
            </p>
          )}
          {warnings.map((warning) => (
            <p key={`${warning.line}:${warning.command}`}>
              line {warning.line}: {warning.command}
              {warning.targetVersion !== null ? ` — planned for v${warning.targetVersion}` : ''}
            </p>
          ))}
        </div>
      )}
      {output.length > 0 && (
        <section className={styles.output} aria-label={pt.editor.output}>
          <h2>{pt.editor.output}</h2>
          {output.map((item, index) =>
            item.kind === 'list' && item.list !== undefined ? (
              <div key={`${item.line}:${index}`}>
                <p>{pt.editor.listRows(item.list.shownRows, item.list.totalRows)}</p>
                <table className={styles.listTable}>
                  <caption>{item.detail}</caption>
                  <thead>
                    <tr>
                      {item.list.columns.map((column) => (
                        <th key={column} scope="col">{column}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {item.list.rows.map((row, rowIndex) => (
                      <tr key={rowIndex}>
                        {row.map((cell, cellIndex) => (
                          <td key={cellIndex}>{cell ?? ''}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p key={`${item.line}:${index}`}>{item.detail}</p>
            ),
          )}
        </section>
      )}
      {ranUnsupported.length > 0 && (
        <p className={styles.status} role="status">
          {pt.editor.unsupportedList}: {ranUnsupported.join(', ')}
        </p>
      )}
      {status !== '' && <p className={styles.status} role="status">{status}</p>}
      <p className={styles.hint}>{pt.editor.functionNotes}</p>
    </section>
  );
}
