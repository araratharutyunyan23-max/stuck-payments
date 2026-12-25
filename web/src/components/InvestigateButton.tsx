import { useLanguage } from '../i18n/language.tsx';

interface InvestigateButtonProps {
  isStarting: boolean;
  onPress: () => void;
}

export function InvestigateButton({ isStarting, onPress }: InvestigateButtonProps) {
  const { t } = useLanguage();
  return (
    <button type="button" className="button button-main w-full" aria-disabled={isStarting} onClick={onPress}>
      {isStarting ? t.receipt.starting : t.receipt.investigate}
    </button>
  );
}
