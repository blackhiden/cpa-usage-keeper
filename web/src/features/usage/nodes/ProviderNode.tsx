import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { Handle, Position } from '@xyflow/react';
import './ProviderNode.scss';

interface ProviderNodeData {
  name: string;
  color?: string;
  isActive?: boolean;
  requestCount?: number;
  activeRequests?: number;
  failures?: number;
  latestStatus?: number;
  latestLatencyMs?: number;
  currentApiKeyName?: string;
  lastApiKeyName?: string;
  nodeWidth?: number;
}

export const ProviderNode = memo(({ data }: { data: ProviderNodeData }) => {
  const { t } = useTranslation();
  const unknownKey = t('usage_stats.live_flow_key_unknown');
  return (
    <div className={`topology-provider-node ${data.isActive ? 'active' : ''}`}>
      <Handle type="target" position={Position.Top} id="top" />
      <Handle type="target" position={Position.Bottom} id="bottom" />
      <Handle type="target" position={Position.Left} id="left" />
      <Handle type="target" position={Position.Right} id="right" />

      <div
        className="provider-content"
        style={{
          width: data.nodeWidth,
          borderColor: data.isActive && data.color ? data.color : undefined,
          boxShadow: data.isActive && data.color ? `0 0 16px ${data.color}` : undefined,
        }}
      >
        <div className="provider-main">
          <span
            className="provider-name"
            style={{ color: data.isActive && data.color ? data.color : undefined }}
          >
            {data.name}
          </span>
          <span className="provider-count">{data.requestCount ?? 0}</span>
          {data.activeRequests ? <span className="provider-inflight">{data.activeRequests}</span> : null}
          {data.isActive && <span className="provider-active" style={{ backgroundColor: data.color }} />}
        </div>
        <div className="provider-annotation">
          <span
            className="provider-key provider-key-current"
            title={t('usage_stats.live_flow_current_key', { name: data.currentApiKeyName || unknownKey })}
          >
            <span className="provider-key-label">{t('usage_stats.live_flow_current_key_label')}</span>
            <span className="provider-key-name">{data.currentApiKeyName || unknownKey}</span>
          </span>
          <span
            className="provider-key provider-key-last"
            title={t('usage_stats.live_flow_last_key', { name: data.lastApiKeyName || unknownKey })}
          >
            <span className="provider-key-label">{t('usage_stats.live_flow_last_key_label')}</span>
            <span className="provider-key-name">{data.lastApiKeyName || unknownKey}</span>
          </span>
        </div>
      </div>
    </div>
  );
});

ProviderNode.displayName = 'ProviderNode';
