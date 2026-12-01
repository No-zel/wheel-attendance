import './festive-ornaments.css';

export function FestiveOrnaments({ classic = false }: { classic?: boolean }) {
  return (
    <div className={`presentation-ornaments ${classic ? 'classic' : ''}`} aria-hidden="true">
      <svg className="ornament-cluster left" viewBox="0 0 240 300" fill="none">
        <path d="M25 0v112m70-112v65m78-65v150" />
        <path d="M15 112h20v8H15zm70-47h20v8H85zm78 85h20v8h-20z" />
        <circle cx="25" cy="158" r="39" />
        <circle cx="95" cy="102" r="28" />
        <circle cx="173" cy="199" r="44" />
        <path d="M-13 157h76M25 120c-24 19-24 56 0 77 24-21 24-58 0-77zM68 102h54M95 74c-17 15-17 41 0 56 17-15 17-41 0-56zM129 199h88M173 155c-28 24-28 65 0 88 28-23 28-64 0-88z" />
        <path d="m155 190 18-18 18 18-18 27-18-27zm-2 0h40M18 254l7 12 14 3-14 4-7 12-4-12-13-4 13-3z" />
      </svg>
      <svg className="ornament-cluster right" viewBox="0 0 240 300" fill="none">
        <path d="M42 0v78m80-78v130m75-130v48" />
        <circle cx="42" cy="117" r="34" />
        <circle cx="122" cy="180" r="43" />
        <circle cx="197" cy="81" r="27" />
        <path d="M8 117h68m-34-34c-20 17-20 51 0 68 20-17 20-51 0-68zM79 180h86m-43-43c-27 23-27 63 0 86 27-23 27-63 0-86zM170 81h54M197 54c-16 14-16 40 0 54 16-14 16-40 0-54zM110 166l24 28m-24 0 24-28m-12-4v36m-18-18h36" />
      </svg>
      <svg className="pine-corner" viewBox="0 0 260 100" fill="none">
        <path d="M0 95 250 12M25 87 22 57m5 29 25 12M52 77 45 40m10 36 29 13M86 64 80 24m9 39 32 12M122 52l-5-34m9 33 31 9M160 40l-2-29m6 28 26 8M195 29l4-24m1 23 24 5" />
      </svg>
    </div>
  );
}
