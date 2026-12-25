import welcome from './family/welcome.webp';
import name from './family/name.webp';
import roles from './family/roles.webp';
import home from './family/home.webp';
import review from './family/review.webp';
import account from './family/account.webp';
import members from './family/members.webp';
import success from './family/success.webp';

const images = { welcome, name, roles, home, review, account, members, success };

export function FamilyArtwork({ scene, label }: { scene: keyof typeof images; label: string }) {
  return (
    <img
      key={scene}
      src={images[scene]}
      alt={label}
      width={1050}
      height={700}
      className="mx-auto mb-3 block h-[clamp(136px,25svh,176px)] w-full max-w-xl object-contain drop-shadow-lg motion-safe:animate-[onboarding-enter_400ms_ease-out_both] lg:h-auto"
    />
  );
}
