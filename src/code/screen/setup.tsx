import type { ModelInfo } from '@netro-runtime/contracts';
import { Box, Text, useInput } from 'ink';
import { useEffect, useRef, useState } from 'react';
import type { Engine } from '../engine.js';
import { awsRegion, modelName, type ModelChoice, type Provider, providers } from '../models.js';
import { copyFromNetroBot, keysInNetroBot, regionInNetroBot } from '../netrobot.js';
import { messageOf } from '../problem.js';
import { localModels, useAwsEnvironment, useKeys, useLocal } from '../setup.js';
import { plain } from '../words.js';
import { Choice, type Option } from './choice.js';
import { type Draft, Input } from './input.js';

type Step =
  | { type: 'start' }
  | { type: 'key'; provider: Provider }
  | { type: 'aws'; provider: Provider }
  /** Without a key, it is for those of the environment. */
  | { type: 'region'; key?: string }
  | { type: 'wait'; text: string }
  | { type: 'local'; models: ModelInfo[] }
  | { type: 'no local' };

export interface SetupScreenProps {
  engine: Engine;
  /** Nothing if the person left it. */
  onDone(model: ModelChoice | undefined): void;
}

const nameOf = (id: string) => providers.find((provider) => provider.id === id)!.name;

/** Takes a key that is pasted, without showing it. */
export function KeyInput({
  text,
  onKey,
  onLeave,
}: {
  text: string;
  onKey(key: string): void;
  onLeave(): void;
}) {
  const draft = useRef<Draft>({ text: '', at: 0, keyAt: 0 });
  useInput((_, key) => {
    if (key.escape) onLeave();
  });
  return (
    <>
      <Text>{text}</Text>
      <Text dimColor>It is kept encrypted on this computer, and no AI model gets to see it.</Text>
      <Input draft={draft} isActive isSecret hint="Your key" onSend={onKey} />
    </>
  );
}

function RegionInput({ onRegion, onLeave }: { onRegion(region: string): void; onLeave(): void }) {
  const usual = awsRegion() ?? 'us-east-1';
  const draft = useRef<Draft>({ text: usual, at: usual.length, keyAt: 0 });
  useInput((_, key) => {
    if (key.escape) onLeave();
  });
  return (
    <>
      <Text>Which AWS region should it use? Press Enter if this is right. Esc goes back.</Text>
      <Input draft={draft} isActive hint="us-east-1" onSend={onRegion} />
    </>
  );
}

/** Asks for the one thing that is needed: an AI key, or a model on this computer. */
export function SetupScreen({ engine, onDone }: SetupScreenProps) {
  const [step, setStep] = useState<Step>({ type: 'start' });
  const [problem, setProblem] = useState<string>();
  const [others, setOthers] = useState<string[]>([]);
  useEffect(() => void keysInNetroBot().then(setOthers), []);

  const go = (next: Step, wrong?: string) => {
    setProblem(wrong);
    setStep(next);
  };
  /** Does something that takes a moment. What goes wrong is said, and can be tried again. */
  const work = (text: string, back: Step, doIt: () => Promise<ModelChoice | undefined>) => {
    go({ type: 'wait', text });
    doIt().then(
      (model) => model && onDone(model),
      (error: unknown) => go(back, plain(messageOf(error))),
    );
  };
  const findLocal = () =>
    work('Asking Ollama for its models', { type: 'no local' }, async () => {
      const models = await localModels(engine);
      if (models.length > 0) go({ type: 'local', models });
      else go({ type: 'no local' }, 'Ollama has no model yet that can use tools.');
      return undefined;
    });

  return (
    <Box flexDirection="column" marginBottom={1}>
      {problem !== undefined && <Text color="red">Problem: {problem}</Text>}
      {step.type === 'start' && (
        <Choice
          title="Which AI should Netro Code use? You can change this later with /setup."
          options={[
            ...(others.length > 0
              ? [
                  {
                    label: `Copy the keys from NetroBot (${others.map(nameOf).join(', ')})`,
                    value: 'netrobot',
                  },
                ]
              : []),
            ...providers.map(({ id, name, variable }) => ({
              label: variable
                ? `${name}, with your own key`
                : `A model on this computer, with ${name}. Free, and your code stays here`,
              value: id,
            })),
          ]}
          onChoose={(id) => {
            if (id === undefined) return onDone(undefined);
            if (id === 'netrobot') {
              return work('Trying the keys', { type: 'start' }, async () =>
                useKeys(engine, await copyFromNetroBot(), regionInNetroBot()),
              );
            }
            if (id === 'ollama') return findLocal();
            const provider = providers.find((provider) => provider.id === id)!;
            go({ type: id === 'bedrock' ? 'aws' : 'key', provider });
          }}
        />
      )}
      {step.type === 'aws' && (
        <Choice
          title="Which AWS keys should it use?"
          options={[
            {
              label:
                'Those in the environment variables (AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY). They are not saved',
              value: 'environment',
            },
            { label: 'A Bedrock API key that I paste', value: 'paste' },
          ]}
          onChoose={(which) => {
            if (which === undefined) return go({ type: 'start' });
            if (which === 'paste') return go({ type: 'key', provider: step.provider });
            if (!awsRegion()) return go({ type: 'region' });
            work('Trying the AWS keys', step, () => useAwsEnvironment(engine));
          }}
        />
      )}
      {step.type === 'key' && (
        <KeyInput
          text={`Paste your key for ${step.provider.name}, and press Enter. You make one at ${step.provider.page}. Esc goes back.`}
          onKey={(key) => {
            const { id } = step.provider;
            if (id === 'bedrock') return go({ type: 'region', key });
            work('Trying the key', step, () => useKeys(engine, { [id]: key }));
          }}
          onLeave={() => go({ type: 'start' })}
        />
      )}
      {step.type === 'region' && (
        <RegionInput
          onRegion={(region) =>
            work('Trying the key', { type: 'start' }, () =>
              step.key === undefined
                ? useAwsEnvironment(engine, region)
                : useKeys(engine, { bedrock: step.key }, region),
            )
          }
          onLeave={() => go({ type: 'start' })}
        />
      )}
      {step.type === 'wait' && <Text dimColor>{step.text}</Text>}
      {step.type === 'local' && (
        <Choice
          title="Which model?"
          options={step.models.map(({ id, suggested }): Option<string> => ({
            label: `${plain(id)}${suggested ? '  (suggested)' : ''}`,
            value: id,
          }))}
          onChoose={(model) => {
            if (model === undefined) return go({ type: 'start' });
            work(`Setting ${modelName({ pluginId: 'ollama', model })}`, step, () =>
              useLocal(engine, model),
            );
          }}
        />
      )}
      {step.type === 'no local' && (
        <Choice
          title={
            'Install Ollama from ollama.com and start it. Then run this in another terminal:\n  ollama pull qwen3.5:4b\nIt is a download of 4 GB, and needs about 8 GB of memory.'
          }
          options={[
            { label: 'Try again', value: true },
            { label: 'Go back', value: false },
          ]}
          onChoose={(again) => (again ? findLocal() : go({ type: 'start' }))}
        />
      )}
    </Box>
  );
}
