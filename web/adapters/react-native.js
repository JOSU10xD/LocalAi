import { Animated as WebAnimated } from 'react-native-web';
export * from 'react-native-web';

export const PermissionsAndroid = undefined;
export const TurboModuleRegistry = { get: () => null, getEnforcing: () => null };
export const Animated = {
  ...WebAnimated,
  timing: (value, config) => WebAnimated.timing(value, { ...config, useNativeDriver: false }),
  spring: (value, config) => WebAnimated.spring(value, { ...config, useNativeDriver: false }),
};

export function requireNativeComponent() {
  return () => null;
}

export const Alert = {
  alert(title, message, buttons = [{ text: 'OK' }], options) {
    const dialog = document.createElement('dialog');
    dialog.className = 'preview-alert';
    dialog.setAttribute('aria-label', title);
    const heading = document.createElement('strong');
    heading.textContent = title;
    dialog.append(heading);
    if (message) {
      const detail = document.createElement('p');
      detail.textContent = message;
      dialog.append(detail);
    }
    const form = document.createElement('form');
    form.method = 'dialog';
    buttons.forEach((action, index) => {
      const button = document.createElement('button');
      button.type = 'submit';
      button.value = String(index);
      button.textContent = action.text || 'OK';
      form.append(button);
    });
    dialog.append(form);
    dialog.addEventListener('cancel', event => {
      if (options?.cancelable === false) event.preventDefault();
    });
    dialog.addEventListener('close', () => {
      dialog.remove();
      if (dialog.returnValue !== '') buttons[Number(dialog.returnValue)]?.onPress?.();
      else options?.onDismiss?.();
    }, { once: true });
    document.body.append(dialog);
    dialog.showModal();
  },
};
